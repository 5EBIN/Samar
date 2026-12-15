import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { closeFactor, lumaPlane, ssimPlane } from '@/lib/ssim';
import { AVIF_MAX_PIXELS, isWebp, rgbaOf, SAMPLE_OVER, sampleTiles, smallPng, squash } from '../imgcodecs';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.object({
  quality: z.number().int().min(20).max(95),
  /** PNG is lossless (OxiPNG); quality and target do not apply to it. AVIF uses jSquash (group 10 part 3.1). */
  format: z.enum(['image/webp', 'image/jpeg', 'image/avif', 'image/png']),
  /** Target quality (group 10 part 3.2): search for the lowest quality whose result still looks the same as the original
   *  (SSIM at least TARGET_SSIM, our own SSIM in lib/ssim.ts) and keep the smallest such file; quality is then ignored. */
  target: z.boolean().optional(),
  /** PNG only: at most 256 colours (our own median cut, lib/quantise.ts; no libimagequant, which is GPL-3.0). Not lossless
   *  unless the image already has 256 colours or fewer. dither spreads the rounding error so gradients do not band. */
  palette: z.boolean().optional(),
  dither: z.boolean().optional(),
}).strict();
export type Options = z.infer<typeof Options>;
export const TARGET_SSIM = 0.98;
export type Try = { q: number; bytes: Uint8Array; ssim: number };

/** Binary search over quality lo..hi for the lowest quality reaching `target`, keeping the smallest file of every try that
 *  reached it (a file can be smaller at a higher quality now and then). When even hi falls short, the hi result is kept and
 *  reached is false. About 7 encodes for 20..95. */
export async function targetSearch(encode: (q: number) => Promise<Uint8Array>, score: (b: Uint8Array) => Promise<number>, target = TARGET_SSIM, lo = 20, hi = 95, check?: () => void) {
  const seen = new Map<number, Try>();
  const at = async (q: number) => {
    let t = seen.get(q);
    if (!t) { check?.(); const bytes = await encode(q); t = { q, bytes, ssim: await score(bytes) }; seen.set(q, t); }
    return t;
  };
  const top = await at(hi);
  if (top.ssim < target) return { best: top, reached: false, tries: seen.size };
  while (lo < hi) { const m = (lo + hi) >> 1; if ((await at(m)).ssim >= target) hi = m; else lo = m + 1; }
  let best = await at(hi);
  for (const t of seen.values()) if (t.ssim >= target && t.bytes.length < best.bytes.length) best = t;
  return { best, reached: true, tries: seen.size };
}

export const extFor = (f: Options['format']) => ({ 'image/webp': '.webp', 'image/jpeg': '.jpg', 'image/avif': '.avif', 'image/png': '.png' })[f];
/** MozJPEG needs a higher quality number than the browser's JPEG for the same look (docs/quality/codecs.md: 3 to 14 more). */
export const MOZ_SPAN = 20;

export const imgcompress: ToolDef<Options> = {
  id: 'imgcompress',
  engines: ['canvas', 'jsquash'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image.');
    const size = await ctx.run('canvas', { op: 'size', image: f.bytes });
    const W = size.width, H = size.height;
    let bytes: Uint8Array, quality = o.quality, extra = '', score: number | undefined, moz = false;
    if (o.format === 'image/png' && o.palette) {
      const rgba = await rgbaOf(ctx, f.bytes, W, H);
      const q = await ctx.run('fflate', { op: 'palettePng', rgba, width: W, height: H, colours: 256, dither: !!o.dither });
      const r = await smallPng(ctx, q.bytes!, W, H);
      bytes = r.bytes;
      if (q.exact) extra = ` · ${q.colours} colour${q.colours === 1 ? '' : 's'}, every pixel kept`;
      else {
        const [a, b] = await Promise.all([ctx.run('canvas', { op: 'luma', image: f.bytes }), ctx.run('canvas', { op: 'luma', image: bytes.slice().buffer })]);
        score = ssimPlane(a.luma!, b.luma!, a.width, a.height);
        extra = ` · 256 colours${o.dither ? ', dithered' : ''} (SSIM ${score.toFixed(3)})`;
      }
    } else if (o.format === 'image/png') {
      // Lossless: the browser's PNG, then OxiPNG when the image is small enough to be quick. Same pixels either way.
      const png = (await ctx.run('canvas', { op: 'encode', image: f.bytes, type: 'image/png' })).bytes!;
      const r = await smallPng(ctx, png, W, H);
      bytes = r.bytes; extra = r.optimised ? ' · lossless, same pixels' : W * H > 4_000_000 ? ' · lossless; extra PNG optimising skipped above 4 megapixels' : ' · lossless';
    } else {
      // JPEG gets a white background (no transparency); WebP and AVIF keep it, as in the demo.
      let rgba: Uint8Array | undefined;
      const pixels = async () => (rgba ??= await rgbaOf(ctx, f.bytes, W, H, o.format === 'image/jpeg' ? '#fff' : undefined));
      let webpOk = true;
      const encode = async (q: number) => {
        if (o.format === 'image/avif') return squash(ctx, 'avif', await pixels(), W, H, q);
        if (o.format === 'image/webp' && !webpOk) return squash(ctx, 'webp', await pixels(), W, H, q);
        const b = (await ctx.run('canvas', { op: 'encode', image: f.bytes, type: o.format, quality: q / 100 })).bytes!;
        if (o.format === 'image/webp' && !isWebp(b)) { webpOk = false; return squash(ctx, 'webp', await pixels(), W, H, q); } // Safari wrote PNG
        return b;
      };
      if (o.target && !(o.format === 'image/avif' && W * H > AVIF_MAX_PIXELS)) {
        // Both sides are compared as luma on white, so JPEG's white background counts as what the original shows.
        const ref = await ctx.run('canvas', { op: 'luma', image: f.bytes });
        const scoreOf = async (b: Uint8Array) => {
          const r = await ctx.run('canvas', { op: 'luma', image: b.slice().buffer });
          return ssimPlane(ref.luma!, r.luma!, ref.width, ref.height);
        };
        if (W * H <= SAMPLE_OVER) {
          const r = await targetSearch(encode, scoreOf);
          let best = r.best, reached = r.reached;
          if (o.format === 'image/jpeg' && r.reached) {
            // MozJPEG is smaller on most images at the same SSIM, larger on some (docs/quality/codecs.md), so try it and keep the smaller.
            const m = await targetSearch(async q => squash(ctx, 'jpeg', await pixels(), W, H, q), scoreOf, undefined, r.best.q, Math.min(95, r.best.q + MOZ_SPAN));
            if (m.reached && m.best.bytes.length < best.bytes.length) { best = m.best; moz = true; reached = true; }
          }
          bytes = best.bytes; quality = best.q; score = best.ssim;
          extra = reached ? ` · quality ${quality}${moz ? ' (MozJPEG)' : ''}, looks the same (SSIM ${score.toFixed(3)})` : ` · quality ${quality}; even the highest quality differs a little from the original (SSIM ${score.toFixed(3)})`;
        } else {
          // Large photo: search on a 2-megapixel sample of full-resolution tiles judged at the whole image's scale, then
          // encode the whole image once and check it; raise the quality a step at a time if the whole image falls short.
          const s = sampleTiles(await pixels(), W, H), fs = closeFactor(W, H);
          const sRef = lumaPlane({ width: s.width, height: s.height, data: s.rgba }, fs);
          const sScore = async (b: Uint8Array) => {
            const r = await ctx.run('canvas', { op: 'luma', image: b.slice().buffer, factor: fs });
            return ssimPlane(sRef.plane, r.luma!, sRef.width, sRef.height);
          };
          const sEncode = async (q: number) => {
            if (o.format === 'image/avif' || (o.format === 'image/webp' && !webpOk)) return squash(ctx, o.format === 'image/avif' ? 'avif' : 'webp', s.rgba, s.width, s.height, q);
            const b = (await ctx.run('canvas', { op: 'fromRgba', rgba: s.rgba.slice(), width: s.width, height: s.height, type: o.format as 'image/jpeg' | 'image/webp', quality: q / 100 })).bytes!;
            if (o.format === 'image/webp' && !isWebp(b)) { webpOk = false; return squash(ctx, 'webp', s.rgba, s.width, s.height, q); }
            return b;
          };
          const r = await targetSearch(sEncode, sScore);
          let q = r.best.q, sBytes = r.best.bytes.length;
          if (o.format === 'image/jpeg' && r.reached) {
            const m = await targetSearch(qq => squash(ctx, 'jpeg', s.rgba, s.width, s.height, qq), sScore, undefined, r.best.q, Math.min(95, r.best.q + MOZ_SPAN));
            if (m.reached && m.best.bytes.length < sBytes) { q = m.best.q; sBytes = m.best.bytes.length; moz = true; }
          }
          const full = async (qq: number) => (moz ? squash(ctx, 'jpeg', await pixels(), W, H, qq) : encode(qq));
          bytes = await full(q); score = await scoreOf(bytes);
          for (let step = 0; step < 3 && score < TARGET_SSIM && q < 95; step++) { q = Math.min(95, q + 3); bytes = await full(q); score = await scoreOf(bytes); }
          quality = q;
          extra = score >= TARGET_SSIM ? ` · quality ${quality}${moz ? ' (MozJPEG)' : ''}, looks the same (SSIM ${score.toFixed(3)})` : ` · quality ${quality}; even the highest quality tried differs a little from the original (SSIM ${score.toFixed(3)})`;
        }
      } else {
        bytes = await encode(o.quality);
        if (o.target) extra = ` · quality ${o.quality}: the look-the-same search is skipped for AVIF above 4 megapixels, because each try takes several seconds`;
      }
    }
    // Never hand back a larger file in the same format (Part 4 found 3 of 20 test images came out larger): keep the
    // original instead and say so. In another format the user asked for, give the result and say how much larger it is.
    const same = sniff(f.bytes) === o.format;
    if (bytes.length >= f.size && same) {
      return {
        files: [{ name: f.name, type: o.format, bytes: new Uint8Array(f.bytes.slice(0)) }],
        message: `${kb(f.size)} · your original is already smaller than anything this setting makes, so it is unchanged (its metadata too: use Remove EXIF and location to clear that)`,
        stats: { before: f.size, after: f.size, saved: 0, quality, kept: 1, mozjpeg: 0 } as Record<string, number>,
      };
    }
    const saved = Math.round((1 - bytes.length / f.size) * 100);
    const change = saved >= 0 ? `${saved}% smaller` : `${-saved}% larger than your original, which is already small for this format`;
    return {
      files: [{ name: baseName(f.name) + extFor(o.format), type: o.format, bytes }],
      message: `${kb(bytes.length)} · ${change}${extra}`,
      stats: { before: f.size, after: bytes.length, saved, quality, mozjpeg: moz ? 1 : 0, ...(score === undefined ? {} : { ssim: score }) } as Record<string, number>,
    };
  },
};

/** The format of an image file from its first bytes (the browser's MIME type can be missing or wrong). */
export function sniff(b: ArrayBuffer): Options['format'] | 'other' {
  const u = new Uint8Array(b, 0, Math.min(16, b.byteLength));
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
  if (isWebp(u)) return 'image/webp';
  if (u.length >= 12 && String.fromCharCode(...u.subarray(4, 12)) === 'ftypavif') return 'image/avif';
  return 'other';
}
