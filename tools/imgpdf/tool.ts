import { z } from 'zod';
import { kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.object({ pageSize: z.enum(['a4', 'letter', 'fit']), margin: z.union([z.literal(0), z.literal(24), z.literal(48)]) }).strict();
export type Options = z.infer<typeof Options>;

/** The demo's layout: the image (in pixels) is scaled to fit inside the margins and centred on the page (in points). */
export function layout(w: number, h: number, o: Options) {
  const mg = o.margin;
  const [W, H] = o.pageSize === 'a4' ? [595, 842] : o.pageSize === 'letter' ? [612, 792] : [w * 0.75 + mg * 2, h * 0.75 + mg * 2];
  const s = Math.min((W - mg * 2) / w, (H - mg * 2) / h), dw = w * s, dh = h * s;
  return { size: [W, H] as [number, number], box: { x: (W - dw) / 2, y: (H - dh) / 2, width: dw, height: dh } };
}

export const imgpdf: ToolDef<Options> = {
  id: 'imgpdf',
  engines: ['canvas', 'pdf-lib'],
  accepts: ['image/'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 500 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    if (!files.length) throw new ToolError('Add at least one image.');
    const pages = [];
    for (const [i, f] of files.entries()) {
      // Every image is re-encoded as a JPEG on white, which also drops its metadata (location, camera).
      const j = await ctx.run('canvas', { op: 'encode', image: f.bytes, type: 'image/jpeg', quality: 0.88, background: '#fff' });
      pages.push({ ...layout(j.width, j.height, o), image: j.bytes!.slice().buffer, kind: 'jpg' as const });
      onProgress?.((i + 1) / files.length * 0.8);
    }
    const r = await ctx.run('pdf-lib', { op: 'compose', pages });
    return { files: [{ name: 'images.pdf', type: 'application/pdf', bytes: r.bytes! }], message: `${files.length} pages · ${kb(r.bytes!.length)}` };
  },
};
