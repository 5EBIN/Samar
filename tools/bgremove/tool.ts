// Background remover (group 11 part 3, beta): finds the subject of a photo with u2netp and saves it as a PNG with a
// transparent background, or as a JPEG on white. Everything runs in this tab; the photo never leaves the device.
// Steps: the canvas engine decodes the photo to RGBA at full size (its own colour profile applied, as on screen), the
// bgmask engine (worker) cuts it out, the canvas engine writes the file. A fresh encode, so photo metadata is dropped.
//
// STANDING RULE (Sebin, 2026-12-15): no model ever scores, ranks or compares layouts or design candidates. This model
// only reads the user's own photo.
import { z } from 'zod';
import { baseName } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.object({
  output: z.enum(['png', 'jpeg-white']).default('png'),
}).strict();
export type Options = z.infer<typeof Options>;

/** A cut-out that keeps almost nothing or almost everything usually means the photo has no clear subject. */
export const unclear = (kept: number) => kept < 0.01 || kept > 0.97;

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
    const { width, height } = await ctx.run('canvas', { op: 'size', image: f.bytes });
    const px = await ctx.run('canvas', { op: 'resample', image: f.bytes, width, height, srgb: true });
    const cut = await ctx.run('bgmask', { rgba: px.bytes!, width, height }, onProgress);
    const png = p.data.output === 'png';
    const file = await ctx.run('canvas', { op: 'fromRgba', rgba: cut.rgba, width, height, type: png ? 'image/png' : 'image/jpeg', quality: png ? undefined : 0.92 });
    const pct = Math.round(cut.kept * 100);
    const odd = unclear(cut.kept);
    return {
      files: [{ name: `${baseName(f.name)}-cutout.${png ? 'png' : 'jpg'}`, type: png ? 'image/png' : 'image/jpeg', bytes: file.bytes! }],
      message: odd
        ? `The subject wasn't clear, so check the result: ${pct}% of the photo was kept. A photo with one main subject works best.`
        : `Background removed: ${pct}% of the photo kept${png ? ', the rest transparent' : ', on white'}. No photo metadata was kept.`,
      kind: odd ? 'warn' : 'ok',
      stats: { kept: cut.kept, width, height },
    };
  },
};
