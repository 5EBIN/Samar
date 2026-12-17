// OCR router vs pure PaddleOCR (Sebin 12-16). Two configurations beside the current reader, for the eval to decide:
// - ROUTER: each page is routed once from the plan's layout copy (engines/ocrprep/route.ts) to CLASSIC (the pre-column
//   path: clean-up, then Tesseract mode 3 on the page, as at 03da6db) or COLUMN (the plan's blocks read one by one,
//   cut from the plain page, no evening out, kept to the text ink). A weak read (mean confidence under 70, under 70% real
//   words, or an ID page whose 12-digit number fails its check) is read by the other path too, and if still weak by
//   PaddleOCR; the best read by one score is kept. The route and why are kept in the page's debug record (on the device).
// - PURE: PaddleOCR's finder and readers on every page, no Tesseract, no routing.
// Both keep the output rules: no "[unreadable]", [QR] for codes and [photo] for the face, what was read shown as read.
// PaddleOCR is not on the live site: the eval hands its runner in with setPaddle (scripts/ocr-eval/ppocr), and until Sebin
// approves the download the tool never loads it.
import type { Lang, OcrLine } from '@/engines/tesseract';
import type { CropsOutput, OcrprepOutput, PlanOutput, WordsOutput } from '@/engines/ocrprep';
import type { PrepInfo } from '@/engines/ocrprep/prep';
/** PaddleOCR's runner as the router uses it (scripts/ocr-eval/ppocr is the eval's; it is on no page of the site). */
export type PpScript = 'latin' | 'deva';
export type PpBox = { x0: number; y0: number; x1: number; y1: number };
export type PpLine = { box: PpBox; text: string; conf: number; script: PpScript; words: { text: string; conf: number }[]; det: number };
export type PpInput = { rgba: Uint8Array; w: number; h: number; skip?: PpBox[]; scripts?: PpScript[]; letter?: number };
export type PpOutput = { lines: PpLine[]; timing: { det: number; rec: number; load: number } };
import { wordRatio } from '@/engines/ocrprep/words';
import { pageText } from './layout';
import { PHOTO, QR, readColumns } from './columns';
import { idHints } from './idcheck';
import { inPlanOrder, realTable, type Options, type PageRead, type ReadHow } from './tool';
import type { ReadWord } from './weak';
import type { ToolDef } from '../types';

type Ctx = Parameters<ToolDef<Options>['pipeline']>[0];
export type ReadMode = 'current' | 'router' | 'pure';
export type Paddle = (input: PpInput, ctx: Ctx) => Promise<PpOutput>;
/** On the site PaddleOCR runs in the engine worker (engines/ppocr); the eval sets its own runner; null takes it away. */
let paddle: Paddle | null = (input, ctx) => ctx.run('ppocr', input) as Promise<PpOutput>;
export function setPaddle(p: Paddle | null) { paddle = p; }
/** Sebin 12-17 (lite eval, then shipped): a page routed as a card (code or photo found) goes straight to PaddleOCR,
 *  when its readers cover the page's languages (English, Hindi; not Arabic). If PaddleOCR can't run (offline before
 *  its files arrived), the page is routed as before. */
let cardsToPaddle = true;
export function setCardsToPaddle(v: boolean) { cardsToPaddle = v; }
const PADDLE_LANGS: readonly Lang[] = ['eng', 'hin'];

/** Weak read (Sebin 12-16, Part 1 step 2): mean confidence under this, or real words under this share. */
export const WEAK_CONF = 70, WEAK_WORDS = 0.7;
/** A read whose ID number fails its check loses this much of its score. */
export const ID_PENALTY = 25;
/** PaddleOCR's CTC confidence runs higher than Tesseract's on the same text (99 against 93 on the ID sheets, where
 *  Tesseract's read was the better one), so its read is kept only when it scores this much more. */
export const PADDLE_MARGIN = 5;
/** A turned retry must keep at least this share of the upright read's words. */
export const TURN_KEEPS = 0.8;
/** Turns tried when the classic read is poor (as at 03da6db). */
const RETRY_BELOW = 60, GOOD = 80;

export type Judged = { conf: number; ratio: number; idFail: boolean; weak: boolean; score: number };
/** The one score every read is judged by: half its mean confidence plus half its real-word share (both 0..100), less
 *  ID_PENALTY on an ID page whose 12-digit number fails the check. */
export function judge(conf: number, ratio: number, idPage: boolean, text: string): Judged {
  const idFail = idPage && /check digit doesn't match/.test(idHints(text));
  return { conf, ratio, idFail, weak: conf < WEAK_CONF || ratio < WEAK_WORDS || idFail, score: 0.5 * conf + 50 * ratio - (idFail ? ID_PENALTY : 0) };
}

/** Where a point of the page as given is on a cleaned page (the inverse of sourcePoint). */
export function pagePoint(i: PrepInfo, ox: number, oy: number): [number, number] {
  let x = ox * i.scale, y = oy * i.scale;
  if (i.turned) {
    const r = (i.turned * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const dx = x - i.size[0] / 2 + 0.5, dy = y - i.size[1] / 2 + 0.5;
    x = c * dx + s * dy + i.turnedSize[0] / 2 - 0.5; y = -s * dx + c * dy + i.turnedSize[1] / 2 - 0.5;
  }
  return [x - i.crop[0], y - i.crop[1]];
}
function sourceXY(i: PrepInfo, px: number, py: number): [number, number] {
  let x = px + i.crop[0], y = py + i.crop[1];
  if (i.turned) {
    const r = (i.turned * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const dx = x - i.turnedSize[0] / 2 + 0.5, dy = y - i.turnedSize[1] / 2 + 0.5;
    x = c * dx - s * dy + i.size[0] / 2 - 0.5; y = s * dx + c * dy + i.size[1] / 2 - 0.5;
  }
  return [x / i.scale, y / i.scale];
}
type B = { x0: number; y0: number; x1: number; y1: number };
/** A box of one cleaned page on another made from the same page as given. */
function across(from: PrepInfo, to: PrepInfo, b: B): B {
  const pts = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => pagePoint(to, ...sourceXY(from, x!, y!)));
  return { x0: Math.min(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), x1: Math.max(...pts.map(p => p[0])), y1: Math.max(...pts.map(p => p[1])) };
}

/** Codes and photos as one marker each, in their place among Tesseract's lines; words read inside them dropped. */
export function withMarkers(lines: OcrLine[], marks: { kind: 'qr' | 'photo'; box: B }[]): OcrLine[] {
  if (!marks.length) return lines;
  const inside = (w: OcrLine['words'][number]) => marks.some(m => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return cx >= m.box.x0 && cx < m.box.x1 && cy >= m.box.y0 && cy < m.box.y1; });
  let out = lines.map(l => ({ ...l, words: l.words.filter(w => !inside(w)) })).filter(l => l.words.length);
  marks.forEach((m, k) => {
    const line: OcrLine = { block: 900000 + k, para: 0, words: [{ text: m.kind === 'qr' ? QR : PHOTO, conf: -1, ...m.box }] };
    const at = out.findIndex(l => Math.min(...l.words.map(w => w.y0)) >= (m.box.y0 + m.box.y1) / 2);
    out = at < 0 ? [...out, line] : [...out.slice(0, at), line, ...out.slice(at)];
  });
  return out;
}

const meanConf = (lines: OcrLine[]) => { const c = lines.flatMap(l => l.words.filter(w => w.conf >= 0 && w.text.trim()).map(w => w.conf)); return c.length ? Math.round(c.reduce((a, b) => a + b, 0) / c.length) : 0; };

type Read = { path: 'classic' | 'column' | 'paddle'; text: string; confidence: number; table: boolean; lines: OcrLine[]; words: ReadWord[]; prep?: PrepInfo; turn: 0 | 1 | 2 | 3; ms: number };

/** CLASSIC: the pre-column path as at 03da6db (clean-up, Tesseract mode 3 on the page, turned when poor), with the
 *  plan's codes and photos as markers (Sebin 12-16: the QR fix applies to every configuration). PDF pages are read as
 *  rendered, without the clean-up, as at 03da6db. */
async function readClassic(ctx: Ctx, png: Uint8Array, langs: Lang[], how: ReadHow, plan: PlanOutput): Promise<Read> {
  const t0 = performance.now();
  const once = async (image0: Uint8Array) => {
    let image = image0, prep: PrepInfo | undefined;
    if (how.clean) {
      const px = await ctx.run('canvas', { op: 'pixels', image: image0.slice().buffer, maxSide: 4096 });
      const r = await ctx.run('ocrprep', { op: 'prepare', rgba: px.bytes!, w: px.width, h: px.height, photo: how.photo }) as OcrprepOutput;
      image = r.pgm; prep = r.info;
    }
    const r = await ctx.run('tesseract', { op: 'recognize', image, langs, psm: 3, rotate: !prep, layout: true });
    return { lines: r.lines ?? [], conf: r.confidence, text: r.text, prep };
  };
  const marksOn = (prep: PrepInfo | undefined) => prep ? plan.blocks.filter(b => b.kind === 'qr' || b.kind === 'photo').map(b => ({ kind: b.kind as 'qr' | 'photo', box: across(plan.info, prep, b.box) })) : [];
  const finish = (x: Awaited<ReturnType<typeof once>>, turn: 0 | 1 | 2 | 3): Read => {
    const lines = turn ? x.lines : withMarkers(x.lines, marksOn(x.prep));
    const t = pageText(lines, x.prep?.table ?? null, x.prep?.letter ?? plan.letter);
    return { path: 'classic', text: t.text || x.text, confidence: x.conf, table: t.table, lines, words: lines.flatMap(l => l.words), ...(x.prep ? { prep: x.prep } : {}), turn, ms: 0 };
  };
  let best = finish(await once(png), 0);
  if (best.confidence < RETRY_BELOW) {
    for (const turn of [1, 3, 2] as const) {
      const r = await ctx.run('canvas', { op: 'encode', image: png.slice().buffer, type: 'image/png', turn });
      const read = finish(await once(r.bytes!), turn);
      // A turned read of an upright page reads a few numbers with high confidence and loses the rest (the ID sheets at
      // 320 px): it replaces the upright read only when it keeps most of its words.
      if (read.text && read.confidence > best.confidence && read.words.length >= TURN_KEEPS * best.words.length) best = read;
      if (best.confidence >= GOOD) break;
    }
  }
  return { ...best, ms: performance.now() - t0 };
}

/** COLUMN: the plan's blocks read one by one (tools/ocr/columns.ts), each cut from the plain page (no evening out)
 *  and kept to its text ink (the ink mask): on the eval the mask kept a nukta that grey crops lost (form-3). */
/** A run of the plan much smaller than a letter (a colon's dot, an anusvara, the dot of an i) is part of the word beside
 *  it, not a line of its own: it is folded into the nearest run within a letter height, which grows to hold it, so it is
 *  read with its word and never on its own as "." (nothing is dropped: a speck with no run near stays). */
export function foldSpecks<T extends { box: B }>(runs: T[], letter: number): T[] {
  const small = (b: B) => b.x1 - b.x0 < letter / 2 && b.y1 - b.y0 < letter / 2;
  const gap = (a: B, b: B) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
  const out = runs.map(r => ({ ...r, box: { ...r.box } }));
  const keep = out.map(r => !small(r.box));
  out.forEach((r, i) => {
    if (keep[i]) return;
    let best = -1, bd = letter;
    out.forEach((q, j) => { if (j !== i && keep[j]) { const d = gap(r.box, q.box); if (d <= bd) { bd = d; best = j; } } });
    if (best < 0) { keep[i] = true; return; }
    const q = out[best]!.box;
    out[best]!.box = { x0: Math.min(q.x0, r.box.x0), y0: Math.min(q.y0, r.box.y0), x1: Math.max(q.x1, r.box.x1), y1: Math.max(q.y1, r.box.y1) };
  });
  return out.filter((_, i) => keep[i]);
}

async function readColumn(ctx: Ctx, langs: Lang[], plan0: PlanOutput): Promise<Read> {
  const t0 = performance.now();
  const plan = { ...plan0, blocks: plan0.blocks.map(b => (b.runs ? { ...b, runs: foldSpecks(b.runs, plan0.letter) } : b)) };
  const want = plan.blocks.filter(b => b.kind === 'text');
  const r = await ctx.run('ocrprep', { op: 'crops', page: plan.plain ?? plan.page, layout: plan.layout, letter: plan.letter, blocks: want.map(b => ({ box: b.box, ...(b.runs ? { runs: b.runs.map(x => x.box) } : {}) })) }) as CropsOutput;
  const blocks = plan.blocks.map(b => ({ ...b, ...(b.runs ? { runs: b.runs.map(x => ({ ...x })) } : {}) }));
  const textBlocks = blocks.filter(b => b.kind === 'text');
  textBlocks.forEach((b, i) => { const c = r.crops[i]!; b.crop = c.crop; b.runs?.forEach((x, j) => { x.crop = c.runs![j]!; }); });
  const words: ReadWord[] = [], lines: OcrLine[] = [];
  const table = realTable(plan.info.table, plan.letter);
  const col = await readColumns({ ...plan, blocks }, langs, async (image, lang, psm) => {
    const x = await ctx.run('tesseract', { op: 'recognize', image, langs: [lang], psm, rotate: false, layout: true });
    for (const l of x.lines ?? []) { lines.push(l); for (const w of l.words) words.push(w); }
    return { text: x.text, conf: x.confidence, lines: x.lines ?? [] };
  }, undefined, table, plan.small);
  return { path: 'column', text: col.text, confidence: col.confidence, table: col.table, lines, words, prep: plan.info, turn: 0, ms: performance.now() - t0 };
}

/** The plain grey page as RGBA, for PaddleOCR. */
function pgmToRgba(b: Uint8Array): { rgba: Uint8Array; w: number; h: number } {
  let i = 0;
  const word = () => { while (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09) i++; let s = ''; while (i < b.length && b[i] !== 0x20 && b[i] !== 0x0a && b[i] !== 0x0d && b[i] !== 0x09) s += String.fromCharCode(b[i++]!); return s; };
  word(); const w = Number(word()), h = Number(word()); word(); i++;
  const rgba = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) { const v = b[i + k]!; rgba[4 * k] = v; rgba[4 * k + 1] = v; rgba[4 * k + 2] = v; rgba[4 * k + 3] = 255; }
  return { rgba, w, h };
}

/** A PaddleOCR line as a Tesseract-shaped line: words spread over the box by their place in the line's characters. */
export function asOcrLine(l: PpLine, k: number): OcrLine {
  const n = Math.max(1, l.text.length), W = l.box.x1 - l.box.x0, out: OcrLine['words'] = [];
  let at = 0, wi = 0;
  for (const part of l.text.split(' ')) {
    if (part) {
      const conf = Math.round(100 * (l.words[wi]?.conf ?? l.conf));
      out.push({ text: part, conf, x0: l.box.x0 + (W * at) / n, x1: l.box.x0 + (W * (at + part.length)) / n, y0: l.box.y0, y1: l.box.y1 });
      wi++;
    }
    at += part.length + 1;
  }
  return { block: k, para: 0, words: out };
}

/** PaddleOCR's finder can box each word of a row on its own (spaced receipts): boxes that share a row (they overlap
 *  by more than half the shorter, side by side) become one line, words left to right. Rows split again at the plan's
 *  block edges in inPlanOrder, so two columns stay apart. */
export function rowsOf(lines: OcrLine[]): OcrLine[] {
  const top = (l: OcrLine) => Math.min(...l.words.map(w => w.y0)), bot = (l: OcrLine) => Math.max(...l.words.map(w => w.y1));
  const left = (l: OcrLine) => Math.min(...l.words.map(w => w.x0)), right = (l: OcrLine) => Math.max(...l.words.map(w => w.x1));
  const out: OcrLine[] = [];
  for (const l of [...lines].filter(q => q.words.length).sort((a, b) => top(a) - top(b) || left(a) - left(b))) {
    const g = out.find(o => Math.min(bot(o), bot(l)) - Math.max(top(o), top(l)) > 0.5 * Math.min(bot(o) - top(o), bot(l) - top(l))
      // Side by side: no word overlaps it across by more than a line and a half's height (the finder grows each box by
      // about three quarters of its height on every side).
      && o.words.every(w => Math.min(w.x1, right(l)) - Math.max(w.x0, left(l)) <= 1.5 * Math.min(w.y1 - w.y0, bot(l) - top(l))));
    if (g) g.words = [...g.words, ...l.words].sort((a, b) => a.x0 - b.x0); else out.push({ ...l, block: out.length, words: [...l.words] });
  }
  return out;
}

const SCRIPTS: Record<Lang, PpScript | null> = { eng: 'latin', hin: 'deva', ara: null };

/** PaddleOCR on the plain planned page: finder boxes inside codes and photos dropped (their markers come from the plan),
 *  each line read with the readers of the languages chosen (the higher CTC confidence kept), lines put in the plan's
 *  XY-cut order with the same-row rule (inPlanOrder). */
async function readPaddle(ctx: Ctx, plan: PlanOutput, langs: Lang[]): Promise<Read> {
  if (!paddle) throw new Error('PaddleOCR is not set up.');
  const t0 = performance.now();
  const px = pgmToRgba(plan.plain ?? plan.page);
  const scripts = [...new Set(langs.map(l => SCRIPTS[l]).filter((s): s is PpScript => !!s))];
  const skip = plan.blocks.filter(b => b.kind !== 'text').map(b => b.box);
  const r = await paddle({ ...px, skip, scripts: scripts.length ? scripts : ['latin'], letter: plan.letter }, ctx);
  const lines = rowsOf(r.lines.map(asOcrLine));
  const ordered = inPlanOrder(lines, plan.blocks);
  const t = pageText(ordered, realTable(plan.info.table, plan.letter), plan.letter, 'tesseract', true);
  return { path: 'paddle', text: t.text, confidence: meanConf(ordered), table: t.table, lines, words: lines.flatMap(l => l.words), prep: plan.info, turn: 0, ms: performance.now() - t0 };
}

async function judged(ctx: Ctx, r: Read, idPage: boolean) {
  const s = await ctx.run('ocrprep', { op: 'words', texts: [r.text] }) as WordsOutput;
  return judge(r.confidence, wordRatio(s.scores[0]!, s.dictionary), idPage, r.text);
}

async function planFor(ctx: Ctx, png: Uint8Array, how: ReadHow): Promise<PlanOutput> {
  const px = await ctx.run('canvas', { op: 'pixels', image: png.slice().buffer, maxSide: 4096 });
  return await ctx.run('ocrprep', { op: 'plan', rgba: px.bytes!, w: px.width, h: px.height, photo: how.photo, plain: true }) as PlanOutput;
}

function asPage(r: Read, plan: PlanOutput, debug: unknown): PageRead {
  return { text: r.text, confidence: r.confidence, turn: r.turn, table: r.table, lines: r.lines, words: r.words, ...(r.prep ? { prep: r.prep } : {}), small: plan.small,
    path: r.path === 'column' ? 'columns' : 'page', debug };
}

/** ROUTER (Part 1). */
export async function readRouted(ctx: Ctx, png: Uint8Array, langs: Lang[], how: ReadHow): Promise<PageRead> {
  const t0 = performance.now();
  const plan = await planFor(ctx, png, how);
  const tPlan = performance.now() - t0, idPage = plan.route.card;
  if (cardsToPaddle && plan.route.card && paddle && langs.every(l => PADDLE_LANGS.includes(l))) {
    try {
      const r = await readPaddle(ctx, plan, langs);
      return asPage(r, plan, { mode: 'router', route: 'paddle', reason: plan.route.reason, kept: 'paddle', plan: Math.round(tPlan), tries: [{ path: 'paddle', ms: Math.round(r.ms), conf: r.confidence }] });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      // PaddleOCR could not run (its files are not here yet and the network is down): route the page as before.
    }
  }
  const run = (p: 'classic' | 'column') => p === 'classic' ? readClassic(ctx, png, langs, how, plan) : readColumn(ctx, langs, plan);
  const first = await run(plan.route.path);
  const tries: { read: Read; j: Judged }[] = [{ read: first, j: await judged(ctx, first, idPage) }];
  const eff = (t: { read: Read; j: Judged }) => t.j.score - (t.read.path === 'paddle' ? PADDLE_MARGIN : 0);
  const best = () => tries.reduce((a, b) => (eff(b) > eff(a) ? b : a));
  if (tries[0]!.j.weak) {
    const other = await run(plan.route.path === 'classic' ? 'column' : 'classic');
    tries.push({ read: other, j: await judged(ctx, other, idPage) });
  }
  if (best().j.weak && paddle) {
    const p = await readPaddle(ctx, plan, langs).catch((e: Error) => { if (e?.name === 'AbortError') throw e; return null; });
    if (p) tries.push({ read: p, j: await judged(ctx, p, idPage) });
  }
  const b = best();
  return asPage(b.read, plan, { mode: 'router', route: plan.route.path, reason: plan.route.reason, kept: b.read.path, plan: Math.round(tPlan),
    tries: tries.map(t => ({ path: t.read.path, ms: Math.round(t.read.ms), conf: t.j.conf, words: Math.round(100 * t.j.ratio), idFail: t.j.idFail, weak: t.j.weak, score: Math.round(t.j.score) })) });
}

/** PURE PaddleOCR (Part 2): no Tesseract, no routing. */
export async function readPure(ctx: Ctx, png: Uint8Array, langs: Lang[], how: ReadHow): Promise<PageRead> {
  const t0 = performance.now();
  const plan = await planFor(ctx, png, how);
  const tPlan = performance.now() - t0;
  const r = await readPaddle(ctx, plan, langs);
  return asPage(r, plan, { mode: 'pure', route: plan.route.path, reason: plan.route.reason, kept: 'paddle', plan: Math.round(tPlan), tries: [{ path: 'paddle', ms: Math.round(r.ms), conf: r.confidence }] });
}
