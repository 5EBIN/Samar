import { z } from 'zod';
import { baseName } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.object({}).strict();
export type Options = z.infer<typeof Options>;

/** The demo's Markdown: one "## Page n" heading per page. */
export const toMarkdown = (pages: string[]) => pages.map((t, i) => `## Page ${i + 1}\n\n${t}`).join('\n\n');
export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
/** The demo calls a file a scan when it has fewer than 20 characters of text per page. */
export const looksScanned = (pages: string[]) => pages.join('\n\n').trim().length < 20 * Math.max(1, pages.length);

export const pdftext: ToolDef<Options> = {
  id: 'pdftext',
  engines: ['pdfjs'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    const r = await ctx.run('pdfjs', { op: 'text', pdf: f.bytes }, onProgress);
    const pages = r.text ?? [], all = pages.join('\n\n'), md = toMarkdown(pages);
    const scan = looksScanned(pages);
    return {
      files: [{ name: baseName(f.name) + '.md', type: 'text/markdown', bytes: new TextEncoder().encode(md) }],
      message: scan ? 'Little or no text: this looks like a scan. Use OCR instead.' : `Read ${r.numPages} page${r.numPages === 1 ? '' : 's'}.`,
      kind: scan ? 'warn' : 'ok',
      stats: { pages: r.numPages, words: wordCount(all), hasText: all.trim() ? 1 : 0 },
    };
  },
};
