// OCR clean-up (Localkit's own code, no library): deskew, Sauvola binarisation, upscale small text, contrast
// normalise, noise and border removal, crop to the text, and table ruling-line detection. Runs in the worker.
// See engines/ocrprep/prep.ts for each step and docs/DECISIONS.md (2026-12-14, group 10 part 2) for the measurements.
import { checkAbort, EngineError, type Engine } from '../types';
import { liftBands } from './bands';
import { routeOf, type Route } from './route';
import { boxBlur, cropGray, flatten, measure, normalise, padWhite, prepare, resize, rotate, sauvola, skewAngle, toGray, toPgm, type Bin, type Gray, type PrepInfo, type Table } from './prep';
import { blockRects, tableRules, type Rect } from './segment';
import { cropOrigin, cropText, planPage, type PlanBlock, type Script } from './plan';
import { scoreText, wordList, type WordScore } from './words';
import type { Box } from './xycut';

/** rgba: the page as RGBA pixels (from the canvas engine's 'pixels' op). photo: blur pixel noise first. segment: also
 *  split the cleaned page into text blocks (engines/ocrprep/segment.ts). */
export type OcrprepInput = { op: 'prepare'; rgba: Uint8Array; w: number; h: number; photo: boolean; segment?: boolean }
  /** The page plan (engines/ocrprep/plan.ts), once per page: layout found on a copy about 1000 px wide, the page
   *  enlarged up to four times toward 28 px letters for reading; crops come later from 'crops'. */
  | { op: 'plan'; rgba: Uint8Array; w: number; h: number; photo: boolean; plain?: boolean }
  /** Word checks on read text (engines/ocrprep/words.ts). */
  | { op: 'words'; texts: string[] }
  /** The column path's crops, made only when the column path runs: the planned page binarised once, kept to the
   *  plan's text ink, cut per block (and per script run of a mixed block). */
  | { op: 'crops'; page: Uint8Array; layout: PlanLayout; letter: number; blocks: { box: Box; runs?: Box[] }[];
    /** Cut from the page as given, grey (the router's column path: no binarising, no ink mask). */ grey?: boolean };
/** pgm: the cleaned page as a binary PGM, which Tesseract reads directly. blocks: the text blocks on it in reading
 *  order, each with a margin of half a letter, as Tesseract's rectangle (asked for with segment). */
export type OcrprepOutput = { pgm: Uint8Array; info: PrepInfo; blocks?: Rect[] };
/** A crop: the image (PGM) and where its top-left pixel is on the planned page. */
export type Crop = { pgm: Uint8Array; origin: [number, number] };
export type PlannedBlock = Omit<PlanBlock, 'lines'> & { lines: number; crop?: Crop; runs?: { box: Box; script: Script | null; crop?: Crop }[] };
/** page: the planned page's grey, kept only around its text ink and ruled lines (what the whole-page read reads). small: the text is too small to read well. */
export type PlanOutput = { page: Uint8Array; /** The planned page, grey, not evened out and not kept to the ink (asked for with plain: the router's column path and PaddleOCR). */ plain?: Uint8Array; /** Which Tesseract path the router sends this page down (engines/ocrprep/route.ts). */ route: Route; size: [number, number]; info: PrepInfo; letter: number; blocks: PlannedBlock[]; cards: Box[]; small: boolean; layout: PlanLayout };
/** How the layout copy maps onto the planned page: the plan's text ink on the copy (w × h), and for a copy pixel x,
 *  page x = (x + at[0] - turned[0] / 2) * k + full[0] / 2 - atF[0] (the same for y). */
export type PlanLayout = { text: Uint8Array; w: number; h: number; at: [number, number]; turned: [number, number]; full: [number, number]; atF: [number, number]; k: number };
export type CropsOutput = { crops: { crop: Crop; runs?: Crop[] }[] };
export type WordsOutput = { scores: WordScore[]; dictionary: boolean };

/** Letter height the column path enlarges toward, and how far it may enlarge (Sebin 12-16: up to 4x, about 28 px). */
export const PLAN_LETTER = 28, PLAN_MAX_SCALE = 4;
/** Layout (orientation, rules, cards, blocks, scripts) is found on a copy about this wide (Sebin 12-16, speed), with
 *  letters at least LAYOUT_LETTER px tall so Devanagari's headline still shows; the boxes are mapped back. */
export const LAYOUT_WIDTH = 1000, LAYOUT_LETTER = 14;
/** Text whose pieces of ink are under this height after enlarging, counting at most two times the enlarging (more
 *  adds pixels, not detail), is too small to read reliably (Sebin 12-16: "still under 14 px"). */
export const SMALL_TEXT = 14, SMALL_COUNTS_SCALE = 2;
export const TOO_SMALL_TEXT = (inkHeight: number | undefined, scale: number) => inkHeight !== undefined && inkHeight > 0 && inkHeight * Math.min(scale, SMALL_COUNTS_SCALE) < SMALL_TEXT;

const MAX_SIDE = 4096;
/** Largest page after upscaling small text: about 16 megapixels, so the clean-up stays near 200 MB on a phone. */
const MAX_AREA = 16_000_000;

export const ocrprep: Engine<OcrprepInput, OcrprepOutput | PlanOutput | WordsOutput | CropsOutput> = {
  id: 'ocrprep',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input, _opts, signal) {
    if (input.op === 'words') {
      const dict = await wordList();
      return { scores: input.texts.map(t => scoreText(t, dict)), dictionary: !!dict };
    }
    if (input.op === 'crops') return cropsOp(input);
    if (input.op !== 'prepare' && input.op !== 'plan') throw new EngineError('Unknown operation.');
    const { rgba, w, h } = input;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16 || w > MAX_SIDE || h > MAX_SIDE) throw new EngineError('That image is too small or too large.');
    if (!(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
    checkAbort(signal);
    // Text on coloured bands is re-made from its best colour channel first (Sebin 12-16, item 2).
    if (input.op === 'plan') return planOp(liftBands(rgba, w, h, toGray(rgba, w, h)).gray, !!input.photo, signal, !!input.plain);
    const r = prepare(liftBands(rgba, w, h, toGray(rgba, w, h)).gray, { denoise: !!input.photo, maxArea: MAX_AREA, binarise: false });
    checkAbort(signal);
    const blocks = input.segment ? blockRects(r.image, r.info) : undefined;
    checkAbort(signal);
    return { pgm: toPgm(r.image), info: r.info, ...(blocks ? { blocks } : {}) };
  },
};


/** The grey page where the planned ink (grown by r pixels) is, white elsewhere. */
function maskedGrey(g: Gray, ink: Bin, r: number): Gray {
  const n = g.d.length, src = new Uint8Array(n), d = new Uint8Array(n);
  for (let i = 0; i < n; i++) src[i] = ink.d[i] ? 255 : 0;
  const m = boxBlur({ w: ink.w, h: ink.h, d: src }, r).d;
  for (let i = 0; i < n; i++) d[i] = m[i]! > 0 ? g.d[i]! : 255;
  return { w: g.w, h: g.h, d };
}

const odd = (n: number) => (Math.round(n) | 1);

/** The page plan (Sebin 12-16). Measured once on the page as given (letter height, ink height, skew); layout found on
 *  a copy about LAYOUT_WIDTH wide; the page Tesseract reads is the full page enlarged toward PLAN_LETTER (up to
 *  PLAN_MAX_SCALE), straightened by the same angle, cropped to the same area and evened out, kept to the plan's ink. */
function planOp(g0: Gray, photo: boolean, signal?: AbortSignal, wantPlain = false): PlanOutput {
  const g = normalise(g0), m = measure(g, false);
  let S = m.L0 ? Math.min(PLAN_MAX_SCALE, Math.max(1, PLAN_LETTER / m.L0)) : 1;
  S = Math.min(S, Math.sqrt(MAX_AREA / (g.w * g.h)));
  if (S <= 1.1) S = 1;
  let a = Math.min(S, Math.max(LAYOUT_WIDTH / g.w, m.L0 ? LAYOUT_LETTER / m.L0 : 0));
  if (Math.abs(a - 1) <= 0.01) a = 1;
  // The layout copy; the skew is measured on it too (an angle does not change with size).
  const gA = a === 1 ? g : resize(g, Math.max(1, Math.round(g.w * a)), Math.max(1, Math.round(g.h * a)));
  const LA = m.L0 * a, angle = m.L0 ? skewAngle(sauvola(gA, Math.max(15, Math.round(LA * 2) | 1))) : 0;
  const A = prepare(gA, { normalised: true, given: { L0: m.L0 ? LA : 20 * a, inkHeight: m.inkHeight, angle, scale: 1 }, denoise: photo, maxArea: MAX_AREA, binarise: false });
  checkAbort(signal);
  const p = planPage(A.image, A.info.letter, [...tableRules(A.info.table), ...(A.info.ruled ?? [])], photo, a);
  checkAbort(signal);
  if (p.text.w !== A.image.w || p.text.h !== A.image.h) throw new EngineError('Could not read that image.');
  const k = S / a;
  // The full page: enlarged, straightened, cropped to the copy's area mapped up, evened out, padded.
  let full = Math.abs(S - 1) > 0.01 ? resize(g, Math.round(g.w * S), Math.round(g.h * S)) : g;
  if (A.info.turned) full = rotate(full, A.info.turned);
  const [WA, HA] = A.info.turnedSize, [WF, HF] = [full.w, full.h];
  const padA = Math.max(16, A.info.letter), at: [number, number] = [A.info.crop[0], A.info.crop[1]];
  const toF = (v: number, axis: 0 | 1) => (v - (axis ? HA : WA) / 2) * k + (axis ? HF : WF) / 2;
  const cx0 = Math.max(0, Math.floor(toF(at[0] + padA, 0))), cy0 = Math.max(0, Math.floor(toF(at[1] + padA, 1)));
  const cx1 = Math.min(WF, Math.ceil(toF(A.info.crop[0] + A.info.crop[2] - padA, 0))), cy1 = Math.min(HF, Math.ceil(toF(A.info.crop[1] + A.info.crop[3] - padA, 1)));
  const LF = Math.max(1, Math.round(A.info.letter * k)), padF = Math.max(16, LF);
  // Ruled lines the copy took out of a table come out of the full page too (a band round each, mapped up). The
  // table's own edges go too: on the smaller copy a rule at the page edge can be missed by the rule finder.
  if (A.info.rulesRemoved && A.info.ruled?.length) {
    const d = full.d.slice(), e = Math.ceil(2 * k);
    for (const q of [...A.info.ruled, ...tableRules(A.info.table)]) {
      const X0 = Math.max(0, Math.floor(toF(q.x0 + at[0], 0)) - e), X1 = Math.min(WF, Math.ceil(toF(q.x1 + at[0], 0)) + e);
      const Y0 = Math.max(0, Math.floor(toF(q.y0 + at[1], 1)) - e), Y1 = Math.min(HF, Math.ceil(toF(q.y1 + at[1], 1)) + e);
      for (let y = Y0; y < Y1; y++) d.fill(255, y * WF + X0, y * WF + X1);
    }
    full = { ...full, d };
  }
  const cropped = cropGray(full, [cx0, cy0, cx1 - cx0, cy1 - cy0]);
  const image = padWhite(normalise(flatten(cropped, Math.max(8, 2 * LF))), padF);
  const plain = wantPlain ? toPgm(padWhite(normalise(cropped), padF)) : undefined;
  checkAbort(signal);
  const atF: [number, number] = [cx0 - padF, cy0 - padF];
  const X = (x: number) => Math.round(toF(x + at[0], 0) - atF[0]), Y = (y: number) => Math.round(toF(y + at[1], 1) - atF[1]);
  const box = (b: Box): Box => ({ x0: Math.max(0, X(b.x0)), y0: Math.max(0, Y(b.y0)), x1: Math.min(image.w, X(b.x1)), y1: Math.min(image.h, Y(b.y1)) });
  const table = (t: Table | null): Table | null => t && { ...t, box: [X(t.box[0]), Y(t.box[1]), X(t.box[0] + t.box[2]) - X(t.box[0]), Y(t.box[1] + t.box[3]) - Y(t.box[1])], cols: t.cols.map(X), rows: t.rows.map(Y) };
  const blocks: PlannedBlock[] = p.blocks.map(b => ({
    kind: b.kind, box: box(b.box), card: b.card, script: b.script, lines: b.lines.length,
    ...(b.script === 'mixed' ? { runs: b.lines.flatMap(l => l.runs.map(rn => ({ box: box(rn.box), script: rn.script }))) } : {}),
  }));
  // The whole-page read gets the full grey page where the plan found text or ruled lines (grown by an eighth of a
  // letter), white elsewhere: Tesseract's own page threshold read receipts' digits better than ours.
  const mask = mapUp(p.page, image.w, image.h, x => (x + atF[0] - WF / 2) / k + WA / 2 - at[0], y => (y + atF[1] - HF / 2) / k + HA / 2 - at[1]);
  const kept = maskedGrey(image, mask, Math.max(1, Math.round(LF / 8)));
  // A line that letters stood on (a card's edge) goes white on the page read, grown by a pixel of the copy, or it joins
  // the letters it touched (Sebin 12-16, item 5).
  if (p.cut) {
    const cut = mapUp(p.cut, image.w, image.h, x => (x + atF[0] - WF / 2) / k + WA / 2 - at[0], y => (y + atF[1] - HF / 2) / k + HA / 2 - at[1]);
    const grown = boxBlur({ w: cut.w, h: cut.h, d: cut.d.map(v => v ? 255 : 0) }, Math.max(1, Math.round(k))).d;
    for (let i = 0; i < grown.length; i++) if (grown[i]! > 0) kept.d[i] = 255;
  }
  const page = toPgm(kept);
  const info: PrepInfo = { ...A.info, scale: S, size: [Math.round(g.w * S), Math.round(g.h * S)], turnedSize: [WF, HF], crop: [atF[0], atF[1], image.w, image.h], letter: LF, table: table(A.info.table),
    ...(A.info.ruled ? { ruled: A.info.ruled.map(q => ({ dir: q.dir, x0: X(q.x0), x1: X(q.x1), y0: Y(q.y0), y1: Y(q.y1) })) } : {}) };
  const route = routeOf(p.text, p.cards, p.blocks.filter(b => b.kind !== 'text').map(b => b.box), p.letter, p.charW);
  return { page, ...(plain ? { plain } : {}), route, size: [image.w, image.h], info, letter: Math.round(p.letter * k), blocks, cards: p.cards.map(box), small: TOO_SMALL_TEXT(m.inkHeight, S),
    layout: { text: p.text.d, w: p.text.w, h: p.text.h, at, turned: [WA, HA], full: [WF, HF], atF, k } };
}

/** A copy's ink (w × h) on a W × H page, nearest pixel, by the inverse maps. */
function mapUp(b: Bin, W: number, H: number, fx: (x: number) => number, fy: (y: number) => number): Bin {
  const xs = new Int32Array(W), d = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) { const v = Math.round(fx(x)); xs[x] = v >= 0 && v < b.w ? v : -1; }
  for (let y = 0; y < H; y++) {
    const v = Math.round(fy(y)); if (v < 0 || v >= b.h) continue;
    const row = v * b.w, o = y * W;
    for (let x = 0; x < W; x++) { const sx = xs[x]!; if (sx >= 0 && b.d[row + sx]) d[o + x] = 1; }
  }
  return { w: W, h: H, d };
}

/** Parses a binary PGM (P5, 8-bit) as written by toPgm. */
function fromPgm(b: Uint8Array): Gray {
  let i = 0, fields: number[] = [];
  const word = () => { while (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09) i++; let s = ''; while (i < b.length && b[i] !== 0x20 && b[i] !== 0x0a && b[i] !== 0x0d && b[i] !== 0x09) s += String.fromCharCode(b[i++]!); return s; };
  if (word() !== 'P5') throw new EngineError('Could not read that image.');
  fields = [Number(word()), Number(word()), Number(word())]; i++;
  const [w, h] = fields as [number, number];
  if (!(w > 0 && h > 0) || b.length - i < w * h) throw new EngineError('Could not read that image.');
  return { w, h, d: b.subarray(i, i + w * h) };
}

/** The column path's crops: the planned page binarised once (Sauvola, window twice a letter), kept to the plan's text
 *  ink mapped up and grown by an eighth of a letter (rules, codes and photos stay out), cut per box. */
function cropsOp(input: { page: Uint8Array; layout: PlanLayout; letter: number; blocks: { box: Box; runs?: Box[] }[]; grey?: boolean }): CropsOutput {
  const g = fromPgm(input.page), L = input.layout, LF = Math.max(6, input.letter);
  if (input.grey) {
    // The router's column path (Sebin 12-16): crops straight from the plain grey page, a quarter letter round the box,
    // padded with half a letter of white.
    const m = Math.max(2, Math.round(LF / 4)), pad = Math.max(4, Math.round(LF / 2));
    const crop = (b: Box): Crop => {
      const x0 = Math.max(0, Math.floor(b.x0) - m), y0 = Math.max(0, Math.floor(b.y0) - m);
      const x1 = Math.min(g.w, Math.ceil(b.x1) + m), y1 = Math.min(g.h, Math.ceil(b.y1) + m);
      return { pgm: toPgm(padWhite(cropGray(g, [x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)]), pad)), origin: [x0 - pad, y0 - pad] };
    };
    return { crops: input.blocks.map(b => ({ crop: crop(b.box), ...(b.runs ? { runs: b.runs.map(crop) } : {}) })) };
  }
  const bin = sauvola(g, odd(Math.max(15, 2 * LF)));
  const ink = mapUp({ w: L.w, h: L.h, d: L.text }, g.w, g.h, x => (x + L.atF[0] - L.full[0] / 2) / L.k + L.turned[0] / 2 - L.at[0], y => (y + L.atF[1] - L.full[1] / 2) / L.k + L.turned[1] / 2 - L.at[1]);
  const near = boxBlur({ w: ink.w, h: ink.h, d: ink.d.map(v => (v ? 255 : 0)) }, Math.max(1, Math.round(LF / 8)));
  const text: Bin = { w: g.w, h: g.h, d: bin.d.map((v, i) => (v && near.d[i]! > 0 ? 1 : 0)) };
  const crop = (b: Box): Crop => ({ pgm: toPgm(cropText(text, b)), origin: cropOrigin(text, b) });
  return { crops: input.blocks.map(b => ({ crop: crop(b.box), ...(b.runs ? { runs: b.runs.map(crop) } : {}) })) };
}
