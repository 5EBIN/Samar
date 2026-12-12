// Markdown to HTML. marked turns the text into HTML in the worker; DOMPurify cleans it on the page.
// Nothing marked writes is shown, copied or saved before it has been cleaned.
import { z } from 'zod';
import { checkInput, ToolError, type Ctx, type ToolDef, type ToolResult } from '../types';

export const SAMPLE = '# Release notes\n\nThe **PDF compressor** now has two modes:\n\n- *Lossless*: keeps text selectable\n- *Strong*: re-renders pages as images\n\n| Mode | Typical saving |\n|---|---|\n| Lossless | 5–20% |\n| Strong | 50–90% |\n\n> Files never leave your browser.\n\n```js\nawait compress(file, { mode: "strong" })\n```';
export const MAX_BYTES = 10 * 1024 * 1024;

/** Markdown in, cleaned HTML out. removed counts the elements and attributes the cleaner took out. */
export async function toHtml(ctx: Ctx, md: string): Promise<{ html: string; removed: number }> {
  if (md.length > MAX_BYTES) throw new ToolError('Over 10 MB: too large for this tab.');
  const { html } = await ctx.run('marked', { op: 'parse', text: md });
  return ctx.run('dompurify', { op: 'markdown', html });
}

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A standalone page around cleaned HTML. Its own CSP lets it run no script, even if opened from disk. */
export function htmlDocument(html: string, title = 'Document'): string {
  return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline'">\n`
    + `<title>${escText(title)}</title>\n<style>body{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 16px}`
    + 'pre{overflow:auto;padding:12px;background:#f4f4f5}table{border-collapse:collapse}th,td{border:1px solid #d4d4d8;padding:4px 8px}'
    + 'blockquote{margin:0;padding-left:12px;border-left:3px solid #d4d4d8;color:#52525b}img{max-width:100%}</style>\n</head>\n'
    + `<body>\n${html}\n</body>\n</html>\n`;
}

const Options = z.object({ text: z.string().max(MAX_BYTES).optional(), title: z.string().max(200).optional() }).strict();
type Options = z.infer<typeof Options>;

export const markdown: ToolDef<Options> = {
  id: 'markdown',
  engines: ['marked', 'dompurify'],
  accepts: ['.md', '.markdown', '.txt', 'text/markdown', 'text/plain'],
  limits: { maxBytes: MAX_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const md = files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? '');
    if (!md.trim()) throw new ToolError('Paste some Markdown first.');
    const r = await toHtml(ctx, md);
    const bytes = new TextEncoder().encode(htmlDocument(r.html, o.title));
    return {
      files: [{ name: 'document.html', type: 'text/html', bytes }],
      message: r.removed ? `Converted. The cleaner removed ${r.removed} unsafe ${r.removed === 1 ? 'item' : 'items'}.` : 'Converted.',
      kind: r.removed ? 'warn' : 'ok',
      stats: { bytes: bytes.length, removed: r.removed },
    };
  },
};
