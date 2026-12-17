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
import type { CropsOutput, PlannedBlock, PlanOutput, WordsOutput } from '@/engines/ocrprep';
import type { PrepInfo, Table } from '@/engines/ocrprep/prep';
import { wordRatio } from '@/engines/ocrprep/words';
import { pageText, wordHeight } from './layout';
import { langOf, offScript, PHOTO, QR, readColumns, scriptShare } from './columns';
import { idHints } from './idcheck';
import { type ReadWord, weakMarks } from './weak';
import { readPure, readRouted, type ReadMode } from './router';
import { checkInput, ToolError, type ToolDef } from '../types';

/** Which reader runs: the router on the site (Sebin 12-17: router, cards to PaddleOCR); the eval also sets 'current'
 *  (the pre-router reader) or 'pure'. */
let mode: ReadMode = 'router';
export function setReadMode(m: ReadMode) { mode = m; }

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
export const TOO_SMALL = 'Image too small to read reliably — use a sharper scan.';
/** Added when the text is too small: what was read is a best guess. */
export const LOW_CONFIDENCE = 'What it could read is a best guess, so check it.';
/** Shown when a page holds a table (Sebin, 12-14). */
export const TABLE_NOTE = 'This page has a table; rows may be lost.';

export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');

/** lines: the words with their boxes, in the image Tesseract read; prep: how that image was made from the page
 * (absent when the page was read as given), to map a box back onto the page. */
/** small: the page's text is too small to read well, judged on the page as given (not on a turned try). */
export type PageRead = { text: string; confidence: number; turn: 0 | 1 | 2 | 3; table: boolean; lines: OcrLine[]; prep?: PrepInfo; small?: boolean;
  /** Which path's text was kept (images only), and what each scored, for the eval and the debug picture. */
  path?: 'columns' | 'page'; debug?: unknown;
  /** The words the text was made from, with Tesseract's confidence (for marking weak words in the result view). */
  words?: ReadWord[] };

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
      const how = { clean, photo: !pdf };
      reads.push(await (mode === 'router' ? readRouted(ctx, images[i]!, o.langs, how) : mode === 'pure' ? readPure(ctx, images[i]!, o.langs, how) : readPage(ctx, images[i]!, o.langs, step, how)));
      step(1);
    }
    const pages = reads.length, text = reads.map(r => idHints(r.text));
    // Weak words (Sebin 12-16, item a): marked over the final text, page by page, for the result view only.
    const marks: ReturnType<typeof weakMarks> = [];
    let all = '';
    text.forEach((t, i) => {
      const head = pages > 1 ? `${i ? '\n\n' : ''}--- Page ${i + 1} ---\n\n` : '';
      all += head;
      const at = all.length;
      for (const m of weakMarks(t, reads[i]!.words ?? reads[i]!.lines.flatMap(l => l.words))) marks.push({ start: at + m.start, end: at + m.end, conf: m.conf });
      all += pages > 1 ? t || '(no text found)' : t;
    });
    const found = reads.filter(r => r.text);
    const words = wordCount(text.join('\n'));
    const confidence = found.length ? Math.round(found.reduce((s, r) => s + r.confidence, 0) / found.length) : 0;
    const turned = reads.filter(r => r.turn).length;
    const tables = reads.map((r, i) => r.table ? i + 1 : 0).filter(Boolean);
    const small = reads.some(r => r.small);
    // Which path won on each page stays on the device: in stats (pages read by columns) and the debug record.
    const stats = { pages, words, confidence, turned, tables: tables.length, small: small ? 1 : 0, columns: reads.filter(r => r.path === 'columns').length };
    const debug = { path: reads[0]?.path ?? null, pages: reads.map(r => ({ path: r.path ?? null, turn: r.turn, ...(r.debug as object | undefined) })) };
    if (!words) {
      return { files: [], kind: 'warn', stats, debug,
        message: small ? TOO_SMALL : `No text found${pages > 1 ? ` on ${pages} pages` : ''}. Try a sharper photo, or check the language.` };
    }
    const parts = [`Read ${words} word${words === 1 ? '' : 's'}${pages > 1 ? ` from ${pages} pages` : ''}.`];
    if (small) parts.push(TOO_SMALL, LOW_CONFIDENCE);
    if (turned) parts.push(pages > 1 ? `${turned} page${turned === 1 ? ' was' : 's were'} sideways or upside down and read turned.` : 'The page was sideways or upside down, so it was read turned.');
    if (total > pages) parts.push(`Only the first ${pages} of ${total} pages were read.`);
    const check = confidence < CHECK_BELOW && !small;
    if (check) parts.push('Some of it may be wrong because the image is blurry, small or faint, so check it before you use it.');
    if (tables.length) parts.push(pages > 1 ? `${tables.length === 1 ? 'Page' : 'Pages'} ${tables.join(', ')} ${tables.length === 1 ? 'has a table' : 'have tables'}; rows may be lost, so check them. Rows are kept as lines with cells separated by tabs.` : `${TABLE_NOTE} Rows are kept as lines with cells separated by tabs.`);
    return {
      files: [{ name: `${baseName(f.name)}-text.txt`, type: 'text/plain', bytes: new TextEncoder().encode(all + '\n') }],
      message: parts.join(' '), kind: check || small || tables.length || total > pages ? 'warn' : 'ok', stats, debug, marks,
    };
  },
};

type Ctx = Parameters<ToolDef<Options>['pipeline']>[0];
/** clean: run the clean-up first; photo: also smooth pixel noise (camera pictures, not rendered PDF pages). */
export type ReadHow = { clean: boolean; photo: boolean };

/** One read of a PDF page as it stands (rendered clean, so not cleaned up): Tesseract reads the whole page in page
 *  segmentation mode 3 and its blocks are put in reading order by XY-cut (tools/ocr/layout.ts). */
async function readOnce(ctx: Ctx, png: Uint8Array, langs: Options['langs'], onProgress?: (p: number) => void): Promise<Omit<PageRead, 'turn'>> {
  const r = await ctx.run('tesseract', { op: 'recognize', image: png, langs, psm: 3, rotate: true, layout: true }, onProgress);
  const lines = r.lines ?? [];
  const t = pageText(lines, null, wordHeight(lines), 'xycut');
  return { text: t.text || r.text, confidence: r.confidence, table: t.table, lines };
}

/** A table the clean-up found counts as one when its rows are text rows (four letters high or less): the borders of
 *  stacked cards also make ruled bands, and reading those as table rows scrambled ID sheets (Sebin 12-16, bisect). */
export function realTable(t: Table | null, letter: number): Table | null {
  if (!t || t.rows.length < 3) return null;
  const gaps = t.rows.slice(1).map((y, i) => y - t.rows[i]!).sort((a, b) => a - b);
  return gaps[gaps.length >> 1]! <= 4 * letter ? t : null;
}

/** Reading order for the whole-page read: each word goes to the planned block that holds its centre (the plan's XY-cut
 *  order), so a line Tesseract read across two columns is split at the gutter. Lines become one per block and line;
 *  words in no block keep Tesseract's place after the planned ones; a code or picture becomes one marker. Pure, so it
 *  is tested directly. */
export function inPlanOrder(lines: OcrLine[], blocks: { kind?: 'text' | 'qr' | 'photo'; script?: PlannedBlock['script']; box: { x0: number; y0: number; x1: number; y1: number } }[], strict = false): OcrLine[] {
  const at = (w: OcrLine['words'][number]) => {
    const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
    const k = blocks.findIndex(b => cx >= b.box.x0 && cx < b.box.x1 && cy >= b.box.y0 && cy < b.box.y1);
    return k < 0 ? blocks.length : k;
  };
  const out: { k: number; i: number; line: OcrLine }[] = [];
  // A code or picture is one marker in its place; whatever Tesseract read inside it is dropped.
  blocks.forEach((b, k) => { if (b.kind === 'qr' || b.kind === 'photo') out.push({ k, i: -1, line: { block: k, para: 0, words: [{ text: b.kind === 'qr' ? QR : PHOTO, conf: -1, ...b.box }] } }); });
  lines.forEach((l, i) => {
    let cur: OcrLine | null = null, ck = -1;
    for (const w of l.words) {
      const k = at(w);
      if (k < blocks.length && blocks[k]!.kind && blocks[k]!.kind !== 'text') continue;
      if (!cur || k !== ck) { cur = { block: k < blocks.length ? k : blocks.length + l.block, para: l.para, words: [] }; ck = k; out.push({ k, i, line: cur }); }
      cur.words.push(w);
    }
  });
  // Inside one planned block (a single column), lines go top to bottom, and left to right where they share a row:
  // Tesseract's own order can put a block's last line first.
  const rtl = (l: OcrLine) => l.words.some(w => /[\u0590-\u08ff]/.test(w.text));
  const top = (l: OcrLine) => Math.min(...l.words.map(w => w.y0)), bot = (l: OcrLine) => Math.max(...l.words.map(w => w.y1));
  const left = (l: OcrLine) => Math.min(...l.words.map(w => w.x0)), right = (l: OcrLine) => Math.max(...l.words.map(w => w.x1));
  // One row (Sebin 12-16, item 3): they overlap by more than half the shorter line, and sit side by side (no overlap
  // across), so two lines stacked in one left-aligned column go top to bottom (DOB before Gender).
  const row = (a: OcrLine, b: OcrLine) => Math.min(bot(a), bot(b)) - Math.max(top(a), top(b)) > 0.5 * Math.min(bot(a) - top(a), bot(b) - top(b))
    && Math.min(right(a), right(b)) - Math.max(left(a), left(b)) <= 0;
  // Too small to read reliably: a line in a one-script block with letters of the other script is a misread.
  void strict; void offScript; // Sebin 12-16: off-script lines are shown as read, never replaced.
  return out.sort((a, b) => a.k - b.k || (a.k >= blocks.length ? a.i - b.i : 0) || (a.i < 0 || b.i < 0 ? a.i - b.i
    : row(a.line, b.line) ? (rtl(a.line) ? -1 : 1) * (a.line.words[0]!.x0 - b.line.words[0]!.x0) : top(a.line) - top(b.line))).map(o => o.line);
}

/** The whole-page path: Tesseract reads the planned page (mode 3, the languages chosen); its blocks go in XY-cut order,
 *  a real table as tab-separated rows; every line is kept as read. */
async function wholeRead(ctx: Ctx, plan: PlanOutput, langs: Options['langs'], onProgress?: (p: number) => void) {
  const r = await ctx.run('tesseract', { op: 'recognize', image: plan.page, langs, psm: 3, rotate: false, layout: true }, onProgress);
  return wholeText(plan, r.lines ?? []);
}

/** The whole-page text from Tesseract's lines (page coordinates): weak lines marked, plan order, tables as rows. */
function wholeText(plan: PlanOutput, raw: OcrLine[]) {
  const strict = plan.small;
  const lines = raw; // Sebin 12-16: every line is shown as read; weak words are reported, never hidden.
  const table = realTable(plan.info.table, plan.letter);
  const ordered = inPlanOrder(lines, plan.blocks, strict);
  const t = pageText(ordered, table, plan.letter, 'tesseract', true);
  const confs = ordered.flatMap(l => l.words.filter(w => w.conf >= 0 && w.text.trim()).map(w => w.conf));
  return { text: t.text, confidence: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0, table: t.table, lines };
}

/** Planned text blocks that the whole-page read left out entirely (Tesseract's page layout can drop a lone column, as
 *  in a table's last column) are read on their own crop (mode 7 for one line, 6 otherwise, in the block's script) and
 *  their lines added in page coordinates; every line from these reads is kept as read. */
async function fillMissed(ctx: Ctx, plan: PlanOutput, whole: Awaited<ReturnType<typeof wholeRead>>, langs: Options['langs']) {
  const inside = (b: PlannedBlock) => whole.lines.some(l => l.words.some(w => {
    const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
    return cx >= b.box.x0 && cx < b.box.x1 && cy >= b.box.y0 && cy < b.box.y1;
  }));
  const missed = plan.blocks.filter(b => b.kind === 'text' && !inside(b));
  if (!missed.length) return whole;
  await withCrops(ctx, plan);
  const add: OcrLine[] = [];
  const got = await Promise.all(missed.map(b => ctx.run('tesseract', { op: 'recognize', image: b.crop!.pgm, langs: [langOf(b.script === 'mixed' ? null : b.script, langs) ?? langs[0]!], psm: b.lines === 1 ? 7 : 6, rotate: false, layout: true })));
  for (const [i, b] of missed.entries()) {
    const x = got[i]!, [ox, oy] = b.crop!.origin;
    for (const l of x.lines ?? []) {
      const ws = l.words.filter(w => w.text.trim());
      if (!ws.length) continue;
      add.push({ block: 10000 + plan.blocks.indexOf(b), para: l.para, words: ws.map(w => ({ ...w, x0: w.x0 + ox, x1: w.x1 + ox, y0: w.y0 + oy, y1: w.y1 + oy })) });
    }
  }
  return add.length ? { ...wholeText(plan, [...whole.lines, ...add]), filled: missed.length } : whole;
}

/** The column path's crops, cut only when it runs (engines/ocrprep 'crops'). */
async function withCrops(ctx: Ctx, plan: PlanOutput) {
  if (plan.blocks.every(b => b.kind !== 'text' || b.crop)) return;
  const want = plan.blocks.filter(b => b.kind === 'text');
  const r = await ctx.run('ocrprep', { op: 'crops', page: plan.page, layout: plan.layout, letter: plan.letter, blocks: want.map(b => ({ box: b.box, ...(b.runs ? { runs: b.runs.map(x => x.box) } : {}) })) }) as CropsOutput;
  want.forEach((b, i) => { const c = r.crops[i]!; b.crop = c.crop; b.runs?.forEach((x, j) => { x.crop = c.runs![j]!; }); });
}
async function planOf(ctx: Ctx, png: Uint8Array, how: ReadHow): Promise<PlanOutput> {
  const px = await ctx.run('canvas', { op: 'pixels', image: png.slice().buffer, maxSide: 4096 });
  return await ctx.run('ocrprep', { op: 'plan', rgba: px.bytes!, w: px.width, h: px.height, photo: how.photo }) as PlanOutput;
}
async function scores(ctx: Ctx, texts: string[]) {
  const r = await ctx.run('ocrprep', { op: 'words', texts }) as WordsOutput;
  return r.scores.map(s => ({ s, ratio: wordRatio(s, r.dictionary) }));
}
/** A turned read replaces the upright one only when clearly better: ten points more confident, and no fewer of its
 *  words real words (so a page read upside down, whose junk can score well, never wins on confidence alone). */
export const TURN_MARGIN = 10;
/** The column path wins only when its words are at least this much more confident than the whole-page read's, and no
 *  fewer of them real words (Sebin 12-16). */
export const COLUMN_MARGIN = 3;
/** The column path is only run when the whole-page read's mean confidence is under this: above it the column path never
 *  won on the eval set (12-16) and doubled the time. */
export const COLUMN_TRY = 90;
/** Share of words that are dictionary words backwards at or above which an upright read counts as upside down. */
export const REVERSED_SHARE = 0.2;

/** Reads one page. PDF pages: as before (whole page, turned when the first read is poor). Images (Sebin 12-16):
 *  - the page is planned once (engines/ocrprep plan: enlarged up to 4x, straightened, binarised once, split into cards
 *    and blocks); a page whose text is too small says so and is never turned;
 *  - orientation once for the whole page: when the upright whole-page read is poor or reads backwards, the page is
 *    tried a quarter, three quarters and half way round, and a turn is kept only when clearly better (TURN_MARGIN);
 *  - then the column path reads the blocks (tools/ocr/columns.ts) and wins over the whole-page read only by
 *    COLUMN_MARGIN with no fewer real words; which path won is kept in the page's stats (on the device only). A page
 *    planned as text blocks stacked in one column, in one script, skips the column path unless the whole-page read
 *    mixed in another script, and so does a page whose whole-page read is already confident (COLUMN_TRY) or whose text
 *    is too small to read reliably (best effort only). */
export async function readPage(ctx: Ctx, png: Uint8Array, langs: Options['langs'], onProgress?: (p: number) => void, how: ReadHow = { clean: false, photo: false }): Promise<PageRead> {
  if (!how.clean) {
    let best: PageRead = { ...(await readOnce(ctx, png, langs, p => onProgress?.(p * 0.97))), turn: 0 };
    if (best.confidence >= RETRY_BELOW) return best;
    for (const turn of [1, 3, 2] as const) {
      const r = await ctx.run('canvas', { op: 'encode', image: png.slice().buffer, type: 'image/png', turn });
      const read = await readOnce(ctx, r.bytes!, langs);
      if (read.text && read.confidence > best.confidence) best = { ...read, turn };
      if (best.confidence >= GOOD) break;
    }
    return best;
  }
  const plan0 = await planOf(ctx, png, how);
  let cur = { plan: plan0, whole: await wholeRead(ctx, plan0, langs, p => onProgress?.(p * 0.3)), turn: 0 as 0 | 1 | 2 | 3 };
  let [sc] = await scores(ctx, [cur.whole.text]);
  const small = plan0.small;
  const backwards = sc!.s.n >= 3 && sc!.s.reversed >= REVERSED_SHARE * sc!.s.n;
  if (!small && (cur.whole.confidence < RETRY_BELOW || backwards)) {
    for (const turn of [1, 3, 2] as const) {
      const r = await ctx.run('canvas', { op: 'encode', image: png.slice().buffer, type: 'image/png', turn });
      const plan = await planOf(ctx, r.bytes!, how), whole = await wholeRead(ctx, plan, langs);
      const [s] = await scores(ctx, [whole.text]);
      if (whole.text && whole.confidence >= cur.whole.confidence + TURN_MARGIN && s!.ratio >= sc!.ratio) { cur = { plan, whole, turn }; sc = s; }
      if (cur.whole.confidence >= GOOD) break;
    }
  }
  const filled = await fillMissed(ctx, cur.plan, cur.whole, langs);
  if (filled !== cur.whole) { cur = { ...cur, whole: filled }; [sc] = await scores(ctx, [filled.text]); }
  const table = realTable(cur.plan.info.table, cur.plan.letter);
  // Text blocks stacked one under another and nothing else (no QR or photo), all in one script: the column path
  // would read the same blocks in the same order, so it is only run when the whole-page read mixed in letters of
  // another script, or the plan found something else.
  const bs = cur.plan.blocks, scr = new Set(bs.map(b => b.script));
  const stacked = bs.length > 0 && bs.every(b => b.kind === 'text') && bs.every((b, i) => bs.every((c, k) => k <= i || b.box.y1 <= c.box.y0 || c.box.y1 <= b.box.y0));
  const oneLang = scr.size === 1 ? (scr.has('latin') ? 'eng' : scr.has('deva') ? 'hin' : null) : null;
  const same = (stacked && (langs.length === 1 || (!!oneLang && langs.includes(oneLang) && scriptShare(cur.whole.text, oneLang) >= 0.98)))
    || cur.whole.confidence >= COLUMN_TRY || small;
  if (!same) await withCrops(ctx, cur.plan);
  const colWords: ReadWord[] = [];
  const col = same ? { text: '', confidence: 0, reads: [], table: false } : await readColumns(cur.plan, langs, async (image, lang, psm) => {
    const x = await ctx.run('tesseract', { op: 'recognize', image, langs: [lang], psm, rotate: false, layout: true });
    for (const l of x.lines ?? []) for (const w of l.words) colWords.push(w);
    return { text: x.text, conf: x.confidence, lines: x.lines ?? [] };
  }, p => onProgress?.(0.3 + 0.67 * p), table, cur.plan.small);
  const [cs] = same ? [sc] : await scores(ctx, [col.text]);
  const useCols = !!col.text && col.confidence >= cur.whole.confidence + COLUMN_MARGIN && cs!.ratio >= sc!.ratio;
  const out = useCols
    ? { text: col.text, confidence: col.confidence, table: col.table }
    : { text: cur.whole.text, confidence: cur.whole.confidence, table: cur.whole.table };
  return { ...out, turn: cur.turn, lines: cur.whole.lines, words: useCols ? colWords : cur.whole.lines.flatMap(l => l.words), prep: cur.plan.info, small, path: useCols ? 'columns' : 'page',
    debug: { size: cur.plan.size, cards: cur.plan.cards, reads: col.reads, whole: cur.whole.confidence, columns: col.confidence, wholeWords: sc!.ratio, columnWords: cs!.ratio } };
}
