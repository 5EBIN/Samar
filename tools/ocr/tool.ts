// OCR: image or scanned PDF to text (HANDOFF §15). Tesseract runs in its own worker; nothing leaves the device.
// A page whose first read is poor is tried again turned a quarter, three quarters and half way round, so a page
// scanned sideways or upside down still reads; the best read by Tesseract's confidence wins.
// Since group 10 (Sebin, 12-14): Tesseract finds columns and blocks itself (page segmentation mode 3, was its
// single-block default), photos are cleaned up first (engines/ocrprep: straightened, small text enlarged, contrast
// evened, cropped to the text), and tables are kept as rows with tab-separated cells and flagged, because a table's
// rows can be lost while Tesseract's confidence stays high. Measurements: docs/ocr-eval/compare.md.
// Since round 13 part C (Sebin, 12-16): a cleaned page is split into blocks by our own rules (engines/ocrprep/segment:
// ruled lines, dropped QR codes and photos, XY-cut with XY-Cut++ ordering, Breuel gutters), each block is read on its
// own (mode 6) in reading order with the language its script shows, and a page whose text is too small says so.
// PDF pages are read in mode 3 and ordered by XY-cut. Measurements and design: docs/DECISIONS.md (round 13 part C).
import { z } from 'zod';
import { baseName } from '@/core/format';
import { LANGS, type OcrLine } from '@/engines/tesseract';
import type { PrepInfo } from '@/engines/ocrprep/prep';
import type { Rect } from '@/engines/ocrprep/segment';
import { pageText, wordHeight } from './layout';
import { readBlocks } from './segmented';
import { checkInput, ToolError, type ToolDef } from '../types';

export const LANG_NAMES: Record<(typeof LANGS)[number], string> = { eng: 'English', ara: 'Arabic', hin: 'Hindi' };
export const MAX_PAGES = 50;
/** Longest side a page is read at: enough for small print on an A4 scan at 300 dpi, without stalling the tab. */
export const READ_SIDE = 4000;
/** A first read below this confidence is tried again turned; a turned read at or above GOOD stops the search. */
export const RETRY_BELOW = 60;
export const GOOD = 80;
/** Mean confidence below this gets a warning to check the text. */
export const CHECK_BELOW = 70;

export const Options = z.object({
  langs: z.array(z.enum(LANGS)).min(1).max(LANGS.length).refine(a => new Set(a).size === a.length, 'Each language once.'),
  maxPages: z.number().int().min(1).max(MAX_PAGES),
  /** Clean the page up before reading: auto does it for photos and other images, not for PDF pages (rendered clean). */
  cleanup: z.enum(['auto', 'on', 'off']),
}).strict();
export type Options = z.infer<typeof Options>;
export const DEFAULTS: Options = { langs: ['eng'], maxPages: 20, cleanup: 'auto' };

/** Whether a page is cleaned up before reading. auto: images yes, PDF pages no (rendered clean); see the clean-up
 *  measurements in docs/ocr-eval/compare.md. */
export function cleanByDefault(cleanup: Options['cleanup'], pdf: boolean, _langs: Options['langs']): boolean {
  return cleanup === 'on' || (cleanup === 'auto' && !pdf);
}
/** Text under this height on the page as given (pixels: the median height of its pieces of ink) is at most 12 px even
 *  after the clean-up enlarges it as far as it goes (three times), and reads badly whatever is done (round 13 part C:
 *  "far below about 20 px after upscaling"). */
export const TOO_SMALL_INK = 5;
export const TOO_SMALL = 'This image is too small to read well — use a sharper or larger one.';
/** Shown when a page holds a table (Sebin, 12-14). */
export const TABLE_NOTE = 'This page has a table; rows may be lost.';

export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');

/** lines: the words with their boxes, in the image Tesseract read; prep: how that image was made from the page
 * (absent when the page was read as given), to map a box back onto the page. */
/** small: the page's text is too small to read well, judged on the page as given (not on a turned try). */
export type PageRead = { text: string; confidence: number; turn: 0 | 1 | 2 | 3; table: boolean; lines: OcrLine[]; prep?: PrepInfo; small?: boolean };

export const ocr: ToolDef<Options> = {
  id: 'ocr',
  engines: ['tesseract', 'canvas', 'pdfjs', 'ocrprep'],
  accepts: ['image/', 'application/pdf', '.pdf'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1, maxPages: MAX_PAGES },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image or a scanned PDF.');
    let images: Uint8Array[], total = 1;
    const pdf = isPdf(f), clean = cleanByDefault(o.cleanup, pdf, o.langs);
    if (pdf) {
      const r = await ctx.run('pdfjs', { op: 'render', pdf: f.bytes, scale: 2, type: 'image/png', maxPages: o.maxPages });
      images = (r.pages ?? []).map(p => p.bytes);
      total = r.numPages;
      if (!images.length) throw new ToolError('This PDF has no pages.');
    } else {
      const r = await ctx.run('canvas', { op: 'encode', image: f.bytes, type: 'image/png', maxSide: READ_SIDE, background: '#fff' });
      images = [r.bytes!];
    }
    const reads: PageRead[] = [];
    for (let i = 0; i < images.length; i++) {
      const step = (p: number) => onProgress?.((i + p) / images.length);
      reads.push(await readPage(ctx, images[i]!, o.langs, step, { clean, photo: !pdf }));
      step(1);
    }
    const pages = reads.length, text = reads.map(r => r.text);
    const all = pages > 1 ? text.map((t, i) => `--- Page ${i + 1} ---\n\n${t || '(no text found)'}`).join('\n\n') : text[0]!;
    const found = reads.filter(r => r.text);
    const words = wordCount(text.join('\n'));
    const confidence = found.length ? Math.round(found.reduce((s, r) => s + r.confidence, 0) / found.length) : 0;
    const turned = reads.filter(r => r.turn).length;
    const tables = reads.map((r, i) => r.table ? i + 1 : 0).filter(Boolean);
    const small = reads.some(r => r.small);
    const stats = { pages, words, confidence, turned, tables: tables.length, small: small ? 1 : 0 };
    if (!words) {
      return { files: [], kind: 'warn', stats,
        message: small ? TOO_SMALL : `No text found${pages > 1 ? ` on ${pages} pages` : ''}. Try a sharper photo, or check the language.` };
    }
    const parts = [`Read ${words} word${words === 1 ? '' : 's'}${pages > 1 ? ` from ${pages} pages` : ''}.`];
    if (small) parts.push(TOO_SMALL);
    if (turned) parts.push(pages > 1 ? `${turned} page${turned === 1 ? ' was' : 's were'} sideways or upside down and read turned.` : 'The page was sideways or upside down, so it was read turned.');
    if (total > pages) parts.push(`Only the first ${pages} of ${total} pages were read.`);
    const check = confidence < CHECK_BELOW && !small;
    if (check) parts.push('Some of it may be wrong because the image is blurry, small or faint, so check it before you use it.');
    if (tables.length) parts.push(pages > 1 ? `${tables.length === 1 ? 'Page' : 'Pages'} ${tables.join(', ')} ${tables.length === 1 ? 'has a table' : 'have tables'}; rows may be lost, so check them. Rows are kept as lines with cells separated by tabs.` : `${TABLE_NOTE} Rows are kept as lines with cells separated by tabs.`);
    return {
      files: [{ name: `${baseName(f.name)}-text.txt`, type: 'text/plain', bytes: new TextEncoder().encode(all + '\n') }],
      message: parts.join(' '), kind: check || small || tables.length || total > pages ? 'warn' : 'ok', stats,
    };
  },
};

type Ctx = Parameters<ToolDef<Options>['pipeline']>[0];
/** clean: run the clean-up first; photo: also smooth pixel noise (camera pictures, not rendered PDF pages). */
export type ReadHow = { clean: boolean; photo: boolean };

/** One read of one image as it stands. Cleaned up first when asked: then the page is split into text blocks by our
 *  own segmentation and each block is read on its own in reading order (round 13 part C; tools/ocr/segmented.ts).
 *  Otherwise, and when no block is found, Tesseract reads the whole page in page segmentation mode 3 and its blocks are
 *  put in reading order by XY-cut (tools/ocr/layout.ts). */
async function readOnce(ctx: Ctx, png: Uint8Array, langs: Options['langs'], how: ReadHow, onProgress?: (p: number) => void): Promise<Omit<PageRead, 'turn'>> {
  let image = png, prep: PrepInfo | undefined, blocks: Rect[] = [];
  if (how.clean) {
    const px = await ctx.run('canvas', { op: 'pixels', image: png.slice().buffer, maxSide: 4096 });
    const r = await ctx.run('ocrprep', { op: 'prepare', rgba: px.bytes!, w: px.width, h: px.height, photo: how.photo, segment: true });
    image = r.pgm; prep = r.info; blocks = r.blocks ?? [];
  }
  if (prep && blocks.length) {
    let done = 0;
    const total = blocks.length * (langs.length > 1 ? 2 : 1);
    const r = await readBlocks(blocks, langs, async (l, rect) => {
      const x = await ctx.run('tesseract', { op: 'recognize', image, langs: l, psm: 6, rotate: false, rect });
      onProgress?.(Math.min(1, ++done / total));
      return { text: x.text, conf: x.confidence };
    }, prep.table);
    return { text: r.text, confidence: r.confidence, table: !!prep.table, lines: [], prep };
  }
  const r = await ctx.run('tesseract', { op: 'recognize', image, langs, psm: 3, rotate: !prep, layout: true }, onProgress);
  const lines = r.lines ?? [];
  const t = pageText(lines, prep?.table ?? null, prep?.letter ?? wordHeight(lines), 'xycut');
  return { text: t.text || r.text, confidence: r.confidence, table: t.table, lines, ...(prep ? { prep } : {}) };
}

/** Reads one page; a poor first read is tried again turned, and the most confident read is kept. */
export async function readPage(ctx: Ctx, png: Uint8Array, langs: Options['langs'], onProgress?: (p: number) => void, how: ReadHow = { clean: false, photo: false }): Promise<PageRead> {
  const first = await readOnce(ctx, png, langs, how, p => onProgress?.(p * 0.97));
  const small = first.prep?.inkHeight !== undefined && first.prep.inkHeight < TOO_SMALL_INK;
  let best: PageRead = { ...first, turn: 0, small };
  if (best.confidence >= RETRY_BELOW) return best;
  for (const turn of [1, 3, 2] as const) {
    const r = await ctx.run('canvas', { op: 'encode', image: png.slice().buffer, type: 'image/png', turn });
    const read = await readOnce(ctx, r.bytes!, langs, how);
    if (read.text && read.confidence > best.confidence) best = { ...read, turn, small };
    if (best.confidence >= GOOD) break;
  }
  return best;
}
