// Image converter: the demo's imgconvert. Every format is encoded at once so the user can pick the smallest.
// The browser's own encoder writes the files. Group 10 part 3.1: PNG is then repacked with OxiPNG (lossless) and, where the
// browser cannot write WebP or AVIF itself, jSquash writes them (AVIF only up to 4 megapixels, because it is slow).
import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { AVIF_MAX_PIXELS, isWebp, rgbaOf, smallPng, squash } from '../imgcodecs';
import { checkInput, ToolError, type OutFile, type ToolDef } from '../types';

export const FORMATS = [
  { type: 'image/webp', name: 'WebP', ext: '.webp' },
  { type: 'image/jpeg', name: 'JPEG', ext: '.jpg' },
  { type: 'image/png', name: 'PNG', ext: '.png' },
  { type: 'image/avif', name: 'AVIF', ext: '.avif' },
] as const;
export type Format = (typeof FORMATS)[number];

export const Options = z.object({ quality: z.number().int().min(30).max(100) }).strict();
export type Options = z.infer<typeof Options>;

/** Size change against the original, as a whole percent (negative is smaller). */
export const change = (out: number, before: number) => Math.round((out / before - 1) * 100);
/** The type of the smallest file; on a tie the first in FORMATS order. */
export const smallest = (files: OutFile[]) => files.reduce<OutFile | null>((m, f) => (!m || f.bytes.length < m.bytes.length ? f : m), null)?.type ?? null;

export const imgconvert: ToolDef<Options> = {
  id: 'imgconvert',
  engines: ['canvas', 'jsquash'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image.');
    const out: OutFile[] = [];
    const { width: W, height: H } = await ctx.run('canvas', { op: 'size', image: f.bytes });
    let rgba: Uint8Array | undefined, skipped = '';
    for (const F of FORMATS) {
      // JPEG has no transparency, so the engine gives it a white background; PNG ignores the quality.
      const r = await ctx.run('canvas', { op: 'encode', image: f.bytes, type: F.type, quality: o.quality / 100 });
      let bytes = r.bytes!;
      if (F.type === 'image/png') bytes = (await smallPng(ctx, bytes, W, H)).bytes;
      else if (r.type !== F.type || (F.type === 'image/webp' && !isWebp(bytes))) {
        // This browser cannot write the format (it wrote PNG instead): jSquash writes it, keeping transparency.
        if (F.type === 'image/jpeg') continue;
        if (F.type === 'image/avif' && W * H > AVIF_MAX_PIXELS) { skipped = ' AVIF skipped above 4 megapixels, because it takes long.'; continue; }
        rgba ??= await rgbaOf(ctx, f.bytes, W, H);
        bytes = await squash(ctx, F.type === 'image/avif' ? 'avif' : 'webp', rgba, W, H, o.quality);
      }
      out.push({ name: baseName(f.name) + F.ext, type: F.type, bytes });
    }
    const best = out.find(x => x.type === smallest(out))!;
    return {
      files: out,
      message: `Smallest: ${FORMATS.find(F => F.type === best.type)!.name}, ${kb(best.bytes.length)} (${change(best.bytes.length, f.size)}% vs original).${skipped}`,
      stats: Object.fromEntries(out.map(x => [x.type, x.bytes.length])),
    };
  },
};
