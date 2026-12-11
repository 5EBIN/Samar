import { z } from 'zod';
import { kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const pdfmerge: ToolDef<Record<string, never>> = {
  id: 'pdfmerge',
  engines: ['pdf-lib'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 200 },
  optionsSchema: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  async pipeline(ctx, files) {
    checkInput(this, files);
    if (files.length < 2) throw new ToolError('Add at least two PDFs.');
    const r = await ctx.run('pdf-lib', { op: 'merge', pdfs: files.map(f => f.bytes) });
    const bytes = r.bytes!;
    return { files: [{ name: 'merged.pdf', type: 'application/pdf', bytes }], message: `Merged ${r.pageCount} pages · ${kb(bytes.length)}` };
  },
};
