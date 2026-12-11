import { z } from 'zod';
import { baseName } from '@/core/format';
import type { RedactBoxes } from '@/engines/pdfjs';
import { checkInput, ToolError, type ToolDef } from '../types';

const MAX_BOXES = 5000;
const Num = z.number().finite().min(0).max(100000);
export const Rect = z.tuple([Num, Num, Num, Num]);
export const Options = z.object({
  /** Boxes per page number, in page points from the top left. */
  boxes: z.record(z.string().regex(/^[1-9]\d{0,5}$/), z.array(Rect).max(MAX_BOXES)),
  stripMeta: z.boolean(),
}).strict().refine(o => Object.values(o.boxes).reduce((s, b) => s + b.length, 0) <= MAX_BOXES, 'Too many boxes.');
export type Options = z.infer<typeof Options>;

/** Pages with at least one box, in order. */
export const markedPages = (boxes: Options['boxes']) =>
  Object.keys(boxes).filter(k => boxes[k]!.length).map(Number).sort((a, b) => a - b);
/** The box under a tap at (x, y), the way the demo removes one: the first that contains the point. */
export const boxAt = (list: Options['boxes'][string], x: number, y: number) =>
  list.findIndex(b => x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]);

/** Redacted pages are drawn at 144 dpi with the boxes painted in, then stored only as that picture. */
export const FLAT_SCALE = 2;

export const pdfredact: ToolDef<Options> = {
  id: 'pdfredact',
  engines: ['pdfjs', 'pdf-lib'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    const pages = markedPages(o.boxes);
    if (!pages.length) throw new ToolError('Mark at least one area to redact.');
    const redact: RedactBoxes = {};
    for (const n of pages) redact[n] = o.boxes[String(n)]!;
    const r = await ctx.run('pdfjs', { op: 'render', pdf: f.bytes.slice(0), scale: FLAT_SCALE, type: 'image/png', pages, redact }, p => onProgress?.(p * 0.8));
    if (pages.some(n => n > r.numPages)) throw new ToolError('Choose pages that are in the file.');
    const flat = r.pages!.map(p => ({ n: p.n, png: p.bytes.slice().buffer, size: [p.ptWidth, p.ptHeight] as [number, number] }));
    const out = await ctx.run('pdf-lib', { op: 'redact', pdf: f.bytes, flat, stripMeta: o.stripMeta }, p => onProgress?.(0.8 + p * 0.2));
    return {
      files: [{ name: baseName(f.name) + '-redacted.pdf', type: 'application/pdf', bytes: out.bytes! }],
      message: `Redacted ${pages.length} page${pages.length === 1 ? '' : 's'}. The text under the boxes no longer exists in the file.`,
      stats: { pages: pages.length, boxes: pages.reduce((s, n) => s + redact[n]!.length, 0) },
    };
  },
};
