import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export type Rot = 0 | 90 | 180 | 270;
export type OrgPage = { n: number; rot: Rot; del: boolean };
export const Options = z.object({
  pages: z.array(z.object({ n: z.number().int().min(1), rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), del: z.boolean() }).strict()).min(1).max(5000),
  perSheet: z.union([z.literal(1), z.literal(2), z.literal(4)]),
}).strict();
export type Options = z.infer<typeof Options>;

/** The demo's page-list edits, as pure functions. */
export const initPages = (count: number): OrgPage[] => Array.from({ length: count }, (_, i) => ({ n: i + 1, rot: 0, del: false }));
export const move = (ps: OrgPage[], i: number, d: -1 | 1): OrgPage[] => {
  const j = i + d; if (j < 0 || j >= ps.length) return ps;
  const out = ps.slice(); [out[i], out[j]] = [out[j]!, out[i]!]; return out;
};
export const rotate = (ps: OrgPage[], i: number): OrgPage[] => ps.map((p, k) => (k === i ? { ...p, rot: ((p.rot + 90) % 360) as Rot } : p));
export const toggle = (ps: OrgPage[], i: number): OrgPage[] => ps.map((p, k) => (k === i ? { ...p, del: !p.del } : p));
export const reset = (ps: OrgPage[]): OrgPage[] => ps.slice().sort((a, b) => a.n - b.n).map(p => ({ ...p, rot: 0, del: false }));

export const pdforg: ToolDef<Options> = {
  id: 'pdforg',
  engines: ['pdf-lib', 'pdfjs'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1, maxPages: 5000 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    const kept = o.pages.filter(p => !p.del).map(p => ({ n: p.n, rot: p.rot }));
    if (!kept.length) throw new ToolError('Keep at least one page.');
    const r = await ctx.run('pdf-lib', { op: 'organize', pdf: f.bytes, pages: kept, perSheet: o.perSheet });
    const bytes = r.bytes!;
    return { files: [{ name: baseName(f.name) + '-organized.pdf', type: 'application/pdf', bytes }], message: `${r.pageCount} page${r.pageCount > 1 ? 's' : ''} · ${kb(bytes.length)}` };
  },
};
