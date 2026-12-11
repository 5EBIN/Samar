import { z } from 'zod';
import { baseName } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const Options = z.object({
  page: z.number().int(),
  position: z.enum(['br', 'bl', 'bc']),
  signature: z.object({
    png: z.instanceof(Uint8Array).refine(b => b.length <= 5 * 1048576 && PNG_MAGIC.every((v, i) => b[i] === v), 'The signature must be a PNG image.'),
    width: z.number().positive(), height: z.number().positive(),
  }).strict(),
}).strict();
export type Options = z.infer<typeof Options>;

/** The demo's placement: 32% of the page width, 30 pt from the bottom and the side. */
export function placement(pageW: number, sigW: number, sigH: number, pos: Options['position']) {
  const w = pageW * 0.32, h = w * sigH / sigW;
  return { x: pos === 'br' ? pageW - w - 30 : pos === 'bl' ? 30 : (pageW - w) / 2, y: 30, width: w, height: h };
}
/** The demo clamps the page number into the file. */
export const clampPage = (p: number, n: number) => Math.min(Math.max(1, p || 1), n);

export const pdfsign: ToolDef<Options> = {
  id: 'pdfsign',
  engines: ['pdf-lib'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    const info = await ctx.run('pdf-lib', { op: 'info', pdf: f.bytes.slice(0) });
    const page = clampPage(o.page, info.pageCount);
    const box = placement(info.sizes![page - 1]![0], o.signature.width, o.signature.height, o.position);
    const r = await ctx.run('pdf-lib', { op: 'stamp', pdf: f.bytes, page, png: o.signature.png.slice().buffer, box });
    return { files: [{ name: baseName(f.name) + '-signed.pdf', type: 'application/pdf', bytes: r.bytes! }], message: `Signed page ${page}.` };
  },
};
