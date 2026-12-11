import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

/** "1-3, 5" → zero-based page indexes, in the order written, without repeats; pages outside 1..n are skipped. */
export function parseRange(s: string, n: number): number[] {
  const out: number[] = [];
  for (const part of s.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    let a = +m[1]!, b = m[2] ? +m[2] : a;
    if (a > b) [a, b] = [b, a];
    for (let i = a; i <= Math.min(b, n); i++) if (i >= 1 && !out.includes(i - 1)) out.push(i - 1);
  }
  return out;
}

export const Options = z.object({ pages: z.string().max(2000) }).strict();
export type Options = z.infer<typeof Options>;

export const pdfsplit: ToolDef<Options> = {
  id: 'pdfsplit',
  engines: ['pdf-lib'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    const { pageCount } = await ctx.run('pdf-lib', { op: 'count', pdf: f.bytes.slice(0) });
    const pages = parseRange(o.pages, pageCount);
    if (!pages.length) throw new ToolError('Choose pages that are in the file, like 1-3, 5.');
    const r = await ctx.run('pdf-lib', { op: 'extract', pdf: f.bytes, pages });
    const bytes = r.bytes!;
    return { files: [{ name: baseName(f.name) + '-pages.pdf', type: 'application/pdf', bytes }], message: `${pages.length} pages · ${kb(bytes.length)}` };
  },
};
