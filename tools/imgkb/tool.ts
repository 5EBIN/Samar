import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.object({
  targetKb: z.number().min(5).max(100 * 1024),
  format: z.enum(['image/jpeg', 'image/webp']),
  /** For the file name, as typed: "50kb" or "2mb". */
  label: z.string().regex(/^\d{1,6}(?:\.\d{1,2})?(?:kb|mb)$/).optional(),
}).strict();
export type Options = z.infer<typeof Options>;

type Encode = (w: number, h: number, q: number) => Promise<Uint8Array>;
export type Found = { bytes: Uint8Array; quality: number; width: number; height: number };

/**
 * The demo's search: up to 6 passes; in each, 8 steps of binary search on quality (0.05–0.95) for the largest
 * quality that fits. If even the lowest quality is too big, shrink the dimensions by sqrt(target / size) × 0.95
 * (at most to 90%, never below 16 px) and try again.
 */
export async function searchToTarget(encode: Encode, natW: number, natH: number, target: number): Promise<Found | null> {
  let w = natW, h = natH;
  for (let pass = 0; pass < 6; pass++) {
    const rw = Math.round(w), rh = Math.round(h);
    let lo = 0.05, hi = 0.95, best: Found | null = null;
    for (let i = 0; i < 8; i++) {
      const m = (lo + hi) / 2, b = await encode(rw, rh, m);
      if (b.length <= target) { best = { bytes: b, quality: m, width: rw, height: rh }; lo = m; } else hi = m;
    }
    if (best) return best;
    const r = Math.sqrt(target / (await encode(rw, rh, 0.05)).length) * 0.95;
    w = Math.max(16, w * Math.min(0.9, r)); h = Math.max(16, h * Math.min(0.9, r));
  }
  return null;
}

export const imgkb: ToolDef<Options> = {
  id: 'imgkb',
  engines: ['canvas'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image.');
    const target = Math.round(o.targetKb * 1024);
    const nat = await ctx.run('canvas', { op: 'size', image: f.bytes });
    const found = await searchToTarget(async (width, height, quality) =>
      (await ctx.run('canvas', { op: 'encode', image: f.bytes, type: o.format, quality, width, height, background: '#fff' })).bytes!, nat.width, nat.height, target);
    if (!found) throw new ToolError('Could not reach that size. Try a larger target.');
    const resized = found.width < nat.width;
    return {
      files: [{ name: `${baseName(f.name)}-${o.label ?? `${o.targetKb}kb`}${o.format === 'image/webp' ? '.webp' : '.jpg'}`, type: o.format, bytes: found.bytes }],
      message: `${kb(found.bytes.length)} at ${Math.round(found.quality * 100)}% quality, ${found.width}×${found.height}px${resized ? ' (resized to fit)' : ''}.`,
      stats: { size: found.bytes.length, quality: found.quality, width: found.width, height: found.height },
    };
  },
};
