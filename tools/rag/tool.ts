import { z } from 'zod';
import { checkInput, ToolError, type Ctx, type InFile, type ToolDef } from '../types';
import { buildIndex, buildPrompt, chunkFile, denseIndex, hybrid, search, type Chunk, type Dense, type Hit, type Index } from './search';

export const MAX_PDF_PAGES = 300;
export const Options = z.object({
  question: z.string().max(2000),
  k: z.number().int().min(1).max(10),
  semantic: z.boolean(),
}).strict();
export type Options = z.infer<typeof Options>;

/** Reads each file to text: PDFs through pdf.js (first 300 pages), everything else as UTF-8. Unreadable files are listed, not fatal. */
export async function readSources(ctx: Ctx, files: InFile[]): Promise<{ texts: [string, string][]; failed: string[] }> {
  const texts: [string, string][] = [], failed: string[] = [];
  for (const f of files) {
    try {
      if (f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf') {
        const r = await ctx.run('pdfjs', { op: 'text', pdf: f.bytes, maxPages: MAX_PDF_PAGES });
        texts.push([f.name, (r.text ?? []).join('\n\n')]);
      } else texts.push([f.name, new TextDecoder().decode(f.bytes)]);
    } catch { failed.push(f.name); }
  }
  return { texts, failed };
}

export const chunkAll = (texts: [string, string][]): Chunk[] => texts.flatMap(([n, t]) => chunkFile(n, t));

/** Embeds every passage on the device with blink-8M (static-embed engine, in the worker). */
export async function embedChunks(ctx: Ctx, chunks: Chunk[], onProgress?: (p: number) => void): Promise<Dense> {
  const r = await ctx.run('static-embed', { op: 'embed', texts: chunks.map(c => c.text) }, onProgress);
  return denseIndex(r.vectors);
}

export async function find(ctx: Ctx, ix: Index, dense: Dense | null, q: string, k: number): Promise<Hit[]> {
  if (!dense) return search(ix, q, k);
  const qv = (await ctx.run('static-embed', { op: 'embed', texts: [q] })).vectors[0]!;
  return hybrid(ix, dense, q, qv, k);
}

export const rag: ToolDef<Options> = {
  id: 'rag',
  engines: ['pdfjs', 'static-embed'],
  accepts: ['.pdf', '.csv', '.tsv', '.txt', '.md', '.json', '.html', '.htm', 'application/pdf', 'text/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 50, maxPages: MAX_PDF_PAGES },
  optionsSchema: Options,
  /** Files in, the grounded prompt out as a text file. The page runs the same steps one at a time. */
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    if (!files.length) throw new ToolError('Add a file to search.');
    const { texts, failed } = await readSources(ctx, files);
    const ix = buildIndex(chunkAll(texts));
    if (!ix.N) throw new ToolError('No text was found in these files.');
    const dense = o.semantic ? await embedChunks(ctx, ix.chunks, onProgress) : null;
    const hits = await find(ctx, ix, dense, o.question.trim(), o.k);
    const prompt = buildPrompt(o.question.trim(), hits);
    return {
      files: [{ name: 'prompt-with-sources.txt', type: 'text/plain', bytes: new TextEncoder().encode(prompt) }],
      message: (hits.length ? `${hits.length} passages found.` : 'No passage matches that question.') + (failed.length ? ` Could not read ${failed.join(', ')}.` : ''),
      kind: hits.length && !failed.length ? 'ok' : 'warn',
      stats: { passages: ix.N, hits: hits.length },
    };
  },
};
