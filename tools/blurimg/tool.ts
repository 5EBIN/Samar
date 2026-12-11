// Blur and redact an image: the demo's blurimg. Boxes are in image pixels and applied at full size by the canvas engine;
// the saved file is a fresh encode, so photo metadata is dropped too.
import { z } from 'zod';
import { baseName } from '@/core/format';
import { MAX_BOXES, type Box } from '@/engines/canvas';
import { checkInput, ToolError, type ToolDef } from '../types';

export const MODES = [['black', 'Solid'], ['pix', 'Pixelate'], ['blur', 'Blur']] as const;
/** The demo's preset boxes on its sample screenshot: the name and contact lines solid, the face pixelated. */
export const SAMPLE_BOXES: Box[] = [[340, 165, 330, 140, 'black'], [140, 152, 160, 140, 'pix']];

const N = z.number().finite();
export const Options = z.object({
  boxes: z.array(z.tuple([N, N, N, N, z.enum(['black', 'pix', 'blur'])])).min(1, 'Add at least one box.').max(MAX_BOXES),
  format: z.enum(['png', 'jpeg']),
}).strict();
export type Options = z.infer<typeof Options>;

/** The rectangle between two points, any corner first. */
export const rectOf = (a: [number, number], b: [number, number]): [number, number, number, number] =>
  [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];

export const blurimg: ToolDef<Options> = {
  id: 'blurimg',
  engines: ['canvas'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const p = Options.safeParse(opts);
    if (!p.success) throw new ToolError(p.error.issues[0]?.message ?? 'Those settings are not valid.');
    const o = p.data, f = files[0];
    if (!f) throw new ToolError('Add an image.');
    const type = o.format === 'png' ? 'image/png' : 'image/jpeg';
    const r = await ctx.run('canvas', { op: 'redact', image: f.bytes, boxes: o.boxes as Box[], type, quality: o.format === 'jpeg' ? 0.9 : undefined });
    const n = o.boxes.length, soft = o.boxes.some(b => b[4] !== 'black');
    return {
      files: [{ name: `${baseName(f.name)}-redacted.${o.format === 'png' ? 'png' : 'jpg'}`, type, bytes: r.bytes! }],
      message: `Saved with ${n} box${n === 1 ? '' : 'es'} hidden and no photo metadata.` + (soft ? ' Pixelated or blurred text can sometimes be read back, so use solid boxes for text.' : ''),
      kind: soft ? 'warn' : 'ok',
      stats: { boxes: n },
    };
  },
};
