import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

// Group 10 part 3.3 (Sebin, 2026-12-14): Balanced and Strong shrink each embedded photo to 150 or 100 dpi at the size it is
// drawn and re-encode it with MozJPEG; text, fonts and drawings are left as they are, and the file is rebuilt with object
// streams. Strong no longer turns pages into pictures, so text stays selectable in every mode.
export const Options = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('lossless') }).strict(),
  z.object({ mode: z.literal('balanced'), quality: z.number().int().min(25).max(90) }).strict(),
  z.object({ mode: z.literal('strong'), quality: z.number().int().min(25).max(90) }).strict(),
]);
export type Options = z.infer<typeof Options>;

export const DPI = { balanced: 150, strong: 100 } as const;
/** A downsampled image is kept only below this share of its stored size; one re-encoded at its own size, below KEEP_SAME. */
export const KEEP = 0.9, KEEP_SAME = 0.8;
/** Images with this many colours or fewer (logos, charts, line art) are left alone: JPEG would blur their edges. */
export const FEW_COLOURS = 256;

/** Percent saved, never below 0 (the demo shows 0% when the output is larger). */
export const savedPercent = (before: number, after: number) => Math.max(0, Math.round((1 - after / before) * 100));

/** The size an image is resampled to: dpi at the largest size it is drawn, never larger than it is. */
export function targetSize(width: number, height: number, drawn: [number, number], dpi: number): [number, number] {
  const s = Math.min(1, Math.max((drawn[0] / 72) * dpi / width, (drawn[1] / 72) * dpi / height));
  return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}

/** True when decoded samples hold at most `limit` colours (checked on up to about a million pixels spread over the image). */
export function fewColours(data: Uint8Array, channels: 1 | 3, limit = FEW_COLOURS) {
  const px = Math.floor(data.length / channels), step = Math.max(1, Math.floor(px / 1_000_000)), seen = new Set<number>();
  for (let i = 0; i < px; i += step) {
    const j = i * channels;
    seen.add(channels === 3 ? (data[j]! << 16) | (data[j + 1]! << 8) | data[j + 2]! : data[j]!);
    if (seen.size > limit) return false;
  }
  return true;
}

export const pdfcompress: ToolDef<Options> = {
  id: 'pdfcompress',
  engines: ['pdf-lib', 'canvas', 'jsquash'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1, maxPages: 1000 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress?: (p: number) => void) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    let bytes: Uint8Array, replaced = 0, found = 0;
    if (o.mode === 'lossless') bytes = (await ctx.run('pdf-lib', { op: 'clean', pdf: f.bytes.slice(0) })).bytes!;
    else {
      const r = await ctx.run('pdf-lib', { op: 'images', pdf: f.bytes.slice(0) });
      if (r.pageCount > this.limits.maxPages!) throw new ToolError(`This tool handles up to ${this.limits.maxPages} pages.`);
      const list = r.images ?? [], dpi = DPI[o.mode], out: { id: string; jpeg: Uint8Array; width: number; height: number; gray: boolean }[] = [];
      found = list.length;
      for (const [i, im] of list.entries()) {
        onProgress?.((i / Math.max(1, list.length)) * 0.9);
        if (im.kind === 'raw' && fewColours(im.data, im.gray ? 1 : 3)) continue;
        const [w, h] = targetSize(im.width, im.height, im.drawn, dpi), same = w === im.width && h === im.height;
        const px = await ctx.run('canvas', im.kind === 'jpeg'
          ? { op: 'resample', image: im.data.slice().buffer, width: w, height: h }
          : { op: 'resample', raw: { data: im.data.slice(), width: im.width, height: im.height, channels: im.gray ? 1 : 3 }, width: w, height: h });
        const enc = (await ctx.run('jsquash', { op: 'encode', format: 'jpeg', rgba: px.bytes!, width: w, height: h, quality: o.quality, gray: im.gray })).bytes;
        if (enc.length < im.stored * (same ? KEEP_SAME : KEEP)) out.push({ id: im.id, jpeg: enc, width: w, height: h, gray: im.gray });
      }
      const rr = await ctx.run('pdf-lib', { op: 'replace-images', pdf: f.bytes.slice(0), images: out });
      bytes = rr.bytes!; replaced = rr.replaced ?? 0;
      onProgress?.(1);
    }
    const what = o.mode === 'lossless' ? '' : ` ${replaced} of ${found} image${found === 1 ? '' : 's'} made smaller; text and drawings unchanged.`;
    // Never hand back a bigger file (Sebin, 2026-12-13): when the result is not smaller, the original is kept.
    if (bytes.length >= f.size) {
      return {
        files: [{ name: f.name, type: 'application/pdf', bytes: new Uint8Array(f.bytes) }],
        message: o.mode === 'lossless'
          ? 'Already optimised: your original file is kept. Balanced or Strong may still shrink a PDF with photos or scans.'
          : `Already optimised: ${o.mode === 'strong' ? 'Strong' : 'Balanced'} mode came out at ${kb(bytes.length)}, not below the original ${kb(f.size)}, so your original file is kept.`,
        kind: 'warn',
        stats: { before: f.size, after: f.size, saved: 0, tried: bytes.length, images: found, replaced },
      };
    }
    const p = savedPercent(f.size, bytes.length);
    return {
      files: [{ name: baseName(f.name) + '-compressed.pdf', type: 'application/pdf', bytes }],
      message: (p > 0 ? `${p}% smaller.` : `Less than 1% smaller (${kb(f.size)} to ${kb(bytes.length)}).`) + what,
      kind: 'ok',
      stats: { before: f.size, after: bytes.length, saved: p, tried: bytes.length, images: found, replaced },
    };
  },
};
