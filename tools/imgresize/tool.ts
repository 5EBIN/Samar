// Resize and crop: the demo's imgresize. Crop to an aspect ratio from the centre, then scale to exact pixels.
import { z } from 'zod';
import { baseName } from '@/core/format';
import { smallPng } from '../imgcodecs';
import { checkInput, ToolError, type ToolDef } from '../types';

export const RATIOS = [['Original', 0], ['1:1', 1], ['4:5', 0.8], ['16:9', 16 / 9], ['9:16', 9 / 16]] as const;
/** Largest output side here (the engine also refuses more than 40 million pixels). The demo saved at most 4,000. */
export const MAX_OUT = 8192;

/** The largest centred rectangle of the given width/height ratio; 0 keeps the whole image. */
export function cropRect(W: number, H: number, ar: number): [number, number, number, number] {
  if (!ar) return [0, 0, W, H];
  let w = W, h = W / ar;
  if (h > H) { h = H; w = H * ar; }
  return [(W - w) / 2, (H - h) / 2, w, h];
}
/** The other side when proportions are kept. */
export const keep = (side: number, from: number, to: number) => Math.max(1, Math.round(side * to / from));

export const Options = z.object({
  ratio: z.number().min(0).max(10),
  width: z.number().int().min(1).max(MAX_OUT),
  height: z.number().int().min(1).max(MAX_OUT),
}).strict();
export type Options = z.infer<typeof Options>;

export const imgresize: ToolDef<Options> = {
  id: 'imgresize',
  engines: ['canvas', 'jsquash'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image.');
    const s = await ctx.run('canvas', { op: 'size', image: f.bytes });
    // PNG stays PNG (it may have transparency); everything else is saved as JPEG at 90%, as in the demo.
    const png = f.type === 'image/png';
    const type = png ? 'image/png' : 'image/jpeg';
    const r = await ctx.run('canvas', { op: 'encode', image: f.bytes, type, quality: 0.9, crop: cropRect(s.width, s.height, o.ratio), width: o.width, height: o.height });
    // Group 10 part 3.1: a PNG is repacked with OxiPNG (lossless, same pixels) when it is small enough to be quick.
    const bytes = png ? (await smallPng(ctx, r.bytes!, r.width, r.height)).bytes : r.bytes!;
    return {
      files: [{ name: `${baseName(f.name)}-${r.width}x${r.height}${png ? '.png' : '.jpg'}`, type, bytes }],
      message: `${r.width}×${r.height}px`,
      stats: { width: r.width, height: r.height },
    };
  },
};
