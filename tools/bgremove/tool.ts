// Background remover (group 11 part 3, beta): finds the subject of a photo with u2netp and saves it as a PNG with a
// transparent background, or as a JPEG on white. Everything runs in this tab; the photo never leaves the device.
// Steps: the canvas engine decodes the photo to RGBA at full size (its own colour profile applied, as on screen), the
// bgmask engine (worker) finds the subject, the user's brush dabs and edge softness are applied to its mask (prep.ts),
// and the canvas engine writes the file. A fresh encode, so photo metadata is dropped.
//
// STANDING RULE (Sebin, 2026-12-15): no model ever scores, ranks or compares layouts or design candidates. This model
// only reads the user's own photo.
import { z } from 'zod';
import { baseName } from '@/core/format';
import { finalMask, keptShare, SOFT_DEFAULT, SOFT_MAX, type Stroke } from '@/engines/bgmask/prep';
import { checkInput, ToolError, type Ctx, type InFile, type ToolDef, type ToolResult } from '../types';

/** Most brush dabs one cut-out keeps (a long session of touch-ups is a few thousand). */
export const MAX_STROKES = 20_000;
const StrokeIn = z.object({
  x: z.number().finite().min(-1e5).max(1e5), y: z.number().finite().min(-1e5).max(1e5),
  r: z.number().finite().min(0.5).max(2000), keep: z.boolean(),
}).strict();
export const Options = z.object({
  /** Which model finds the subject (Sebin, round 13 answer 2): u2netp for products and objects, MediaPipe's Selfie
   *  Segmentation for people. */
  subject: z.enum(['object', 'person']).default('object'),
  output: z.enum(['png', 'jpeg-white']).default('png'),
  /** Edge softness (Sebin, item 2): 0 crisp, 1 as the model made it, up to 10 softer. */
  soft: z.number().int().min(0).max(SOFT_MAX).default(SOFT_DEFAULT),
  /** Keep/erase brush dabs in the photo's own pixels, applied before the softness. */
  strokes: z.array(StrokeIn).max(MAX_STROKES).default([]),
}).strict();
export type Options = z.infer<typeof Options>;

/** A cut-out that keeps under 5% or over 90% of the photo usually means a busy scene with no clear subject
 *  (Sebin, item 2, 2026-12-15; was under 1% or over 97%). */
export const unclear = (kept: number) => kept < 0.05 || kept > 0.9;
export const BUSY = 'This photo may be too busy.';

export type Cut = { rgba: Uint8Array; alpha: Uint8Array; width: number; height: number };
/** Decodes the photo and finds the subject: the model's mask before any touch-ups. */
export async function cut(ctx: Ctx, f: InFile, onProgress?: (p: number) => void, mode: Options['subject'] = 'object'): Promise<Cut> {
  const { width, height } = await ctx.run('canvas', { op: 'size', image: f.bytes });
  const px = await ctx.run('canvas', { op: 'resample', image: f.bytes, width, height, srgb: true });
  const r = await ctx.run('bgmask', { rgba: px.bytes!, width, height, mode }, onProgress);
  return { rgba: px.bytes!, alpha: r.alpha, width, height };
}

/** Applies the brush and the softness and writes the file. A fresh encode, so photo metadata is dropped. */
export async function finish(ctx: Ctx, c: Cut, name: string, o: Options): Promise<ToolResult> {
  const { width, height } = c;
  const alpha = finalMask(c.alpha, width, height, o.strokes as Stroke[], o.soft);
  const rgba = new Uint8Array(c.rgba);
  for (let p = 0; p < alpha.length; p++) rgba[p * 4 + 3] = Math.min(rgba[p * 4 + 3]!, alpha[p]!);
  const png = o.output === 'png';
  const file = await ctx.run('canvas', { op: 'fromRgba', rgba, width, height, type: png ? 'image/png' : 'image/jpeg', quality: png ? undefined : 0.92 });
  const kept = keptShare(alpha), pct = Math.round(kept * 100), odd = unclear(kept);
  return {
    files: [{ name: `${baseName(name)}-cutout.${png ? 'png' : 'jpg'}`, type: png ? 'image/png' : 'image/jpeg', bytes: file.bytes! }],
    message: odd
      ? `${BUSY} ${pct}% of it was kept, so check the result and use the Keep and Erase brushes to fix it.`
      : `Background removed: ${pct}% of the photo kept${png ? ', the rest transparent' : ', on white'}. No photo metadata was kept.`,
    kind: odd ? 'warn' : 'ok',
    stats: { kept, width, height },
  };
}

export const bgremove: ToolDef<Options> = {
  id: 'bgremove',
  engines: ['canvas', 'bgmask'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const p = Options.safeParse(opts ?? {});
    if (!p.success) throw new ToolError(p.error.issues[0]?.message ?? 'Those settings are not valid.');
    const f = files[0];
    if (!f) throw new ToolError('Add a photo.');
    return finish(ctx, await cut(ctx, f, onProgress, p.data.subject), f.name, p.data);
  },
};
