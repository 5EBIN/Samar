import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.object({ quality: z.number().int().min(20).max(95), format: z.enum(['image/webp', 'image/jpeg']) }).strict();
export type Options = z.infer<typeof Options>;
export const extFor = (f: Options['format']) => (f === 'image/webp' ? '.webp' : '.jpg');

export const imgcompress: ToolDef<Options> = {
  id: 'imgcompress',
  engines: ['canvas'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image.');
    // JPEG gets a white background (no transparency); WebP keeps it, as in the demo.
    const r = await ctx.run('canvas', { op: 'encode', image: f.bytes, type: o.format, quality: o.quality / 100 });
    const saved = Math.max(0, Math.round((1 - r.bytes!.length / f.size) * 100));
    return {
      files: [{ name: baseName(f.name) + extFor(o.format), type: o.format, bytes: r.bytes! }],
      message: `${kb(r.bytes!.length)} · ${saved}% smaller`,
      stats: { before: f.size, after: r.bytes!.length, saved },
    };
  },
};
