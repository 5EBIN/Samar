import { z } from 'zod';
import { checkInput, ToolError, type Ctx, type InFile, type ToolDef } from '../types';
import { LANGS, type Lang } from '@/engines/tesseract';
import { buildIndex, buildPrompt, chunkFile, chunkOcrPage, joinColumnBlocks, chunkText, denseIndex, hybrid, isLow, search, type Chunk, type Dense, type Hit, type Index } from './search';

export const MAX_PDF_PAGES = 300;
export const Options = z.object({
  question: z.string().max(2000),
  k: z.number().int().min(1).max(10),
  semantic: z.boolean(),
  /** Languages for scanned PDF pages (read with OCR); English when left out. */
  ocrLangs: z.array(z.enum(LANGS)).min(1).max(LANGS.length).optional(),
}).strict();
export type Options = z.infer<typeof Options>;

/** A PDF page with fewer visible characters than this has no text layer (a scan) and is read with OCR. */
export const MIN_PAGE_TEXT = 16;
/** Scanned pages read with OCR per search, so a large scan can't stall the tab for long. */
export const MAX_OCR_PAGES = 50;

/** pages: each OCR'd page's rendered image (PNG), by the key its passages carry, so an answer can show the region it
 *  was read from beside it. */
export type Sources = { texts: [string, string][]; chunks: Chunk[]; failed: string[]; notes: string[]; pages: Map<string, Uint8Array> };
const pageList = (ns: number[]) => ns.length === 1 ? `Page ${ns[0]}` : `Pages ${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`;

/**
 * Reads each file to text: PDFs through pdf.js (first 300 pages), everything else as UTF-8. A PDF page without a text
 * layer is rendered and read with OCR (Tesseract, in the languages given), and the note says which pages were. Pages
 * keep their own passages there (page N, …); OCR passages follow Tesseract's blocks and carry their word confidence.
 * Unreadable files are listed, not fatal.
 */
export async function readSources(ctx: Ctx, files: InFile[], ocrLangs: Lang[] = ['eng'], onProgress?: (p: number) => void): Promise<Sources> {
  const texts: [string, string][] = [], chunks: Chunk[] = [], failed: string[] = [], notes: string[] = [], pageImgs = new Map<string, Uint8Array>();
  for (const f of files) {
    try {
      if (f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf') {
        // A copy each time: pdf.js takes the bytes it is given (the buffer is detached), and scanned pages are rendered after.
        const r = await ctx.run('pdfjs', { op: 'text', pdf: f.bytes.slice(0), maxPages: MAX_PDF_PAGES });
        const pages = r.text ?? [];
        const scanned = pages.map((t, i) => [t, i + 1] as const).filter(([t]) => t.replace(/\s/g, '').length < MIN_PAGE_TEXT).map(([, n]) => n);
        if (!scanned.length) { texts.push([f.name, pages.join('\n\n')]); continue; }
        const read = scanned.slice(0, MAX_OCR_PAGES), done: number[] = [];
        for (const [i, t] of pages.entries()) {
          const n = i + 1;
          if (!scanned.includes(n)) { chunks.push(...chunkText(f.name, t).map(c => ({ ...c, loc: `page ${n}, ${c.loc}` }))); continue; }
          if (!read.includes(n)) continue;
          const img = await ctx.run('pdfjs', { op: 'render', pdf: f.bytes.slice(0), scale: 2, type: 'image/png', pages: [n] });
          // PSM 3 (automatic layout) so columns are read one after the other, not across (group 10).
          const png = img.pages![0]!.bytes;
          const o = await ctx.run('tesseract', { op: 'recognize', image: png, langs: ocrLangs, detail: true, psm: 3 });
          const key = `${files.indexOf(f)}:${n}`;
          const cs = chunkOcrPage(f.name, n, joinColumnBlocks(o.blocks ?? []), key);
          if (cs.some(c => c.box)) pageImgs.set(key, png);
          chunks.push(...cs);
          done.push(n);
          onProgress?.(done.length / read.length);
        }
        if (done.length) notes.push(`${f.name}: ${pageList(done)} read with OCR.`);
        if (scanned.length > read.length) notes.push(`${f.name}: only the first ${MAX_OCR_PAGES} scanned pages were read.`);
      } else texts.push([f.name, new TextDecoder().decode(f.bytes)]);
    } catch { failed.push(f.name); }
  }
  return { texts, chunks, failed, notes, pages: pageImgs };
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
  engines: ['pdfjs', 'static-embed', 'tesseract'],
  accepts: ['.pdf', '.csv', '.tsv', '.txt', '.md', '.json', '.html', '.htm', 'application/pdf', 'text/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 50, maxPages: MAX_PDF_PAGES },
  optionsSchema: Options,
  /** Files in, the grounded prompt out as a text file. The page runs the same steps one at a time. */
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    if (!files.length) throw new ToolError('Add a file to search.');
    const { texts, chunks, failed, notes } = await readSources(ctx, files, o.ocrLangs);
    const ix = buildIndex([...chunkAll(texts), ...chunks]);
    if (!ix.N) throw new ToolError('No text was found in these files.');
    const dense = o.semantic ? await embedChunks(ctx, ix.chunks, onProgress) : null;
    const hits = await find(ctx, ix, dense, o.question.trim(), o.k);
    const prompt = buildPrompt(o.question.trim(), hits);
    return {
      files: [{ name: 'prompt-with-sources.txt', type: 'text/plain', bytes: new TextEncoder().encode(prompt) }],
      message: [hits.length ? `${hits.length} passages found.` : 'No passage matches that question.', ...notes, ...(failed.length ? [`Could not read ${failed.join(', ')}.`] : [])].join(' '),
      kind: hits.length && !failed.length ? 'ok' : 'warn',
      stats: { passages: ix.N, hits: hits.length, lowConfidence: hits.filter(isLow).length },
    };
  },
};
