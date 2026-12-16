// OCR router (Sebin 12-16, router vs pure PaddleOCR, Part 1 step 1): which Tesseract path a page goes down, decided once
// from the plan's layout copy (about 1000 px wide; no extra pass, no model, rules only).
// - CLASSIC (the pre-column path: clean-up, then Tesseract's own page layout, mode 3): a single column (no gutter), or a
//   card (the plan found a code or a photo on the page), or a receipt (a narrow, tall run of text).
// - COLUMN (the plan's blocks read one by one): at least one gutter with at least two columns of three lines or more,
//   or a form (label: value rows whose values start at one aligned edge).
// A gutter is a vertical strip of white at least two median character widths wide that runs at least 60% of the text
// height, with text on both sides, inside a card of the plan (or the page).
import { components, type Bin } from './prep';
import { labelValue, toLines } from './plan';
import type { Box } from './xycut';

export type RoutePath = 'classic' | 'column';
export type Route = {
  path: RoutePath; reason: string;
  /** Gutters found (x on the layout copy), the columns of three lines or more beside them, and the other features. */
  gutters: number; columns: number; form: boolean; card: boolean; receipt: boolean; letter: number; charW: number;
};
/** Gutter: at least this many median character widths wide, white over at least this share of the text height. */
export const GUTTER_WIDTH = 2, GUTTER_RUN = 0.6;
/** A column counts with at least this many lines; a form with at least this many aligned label: value rows. */
export const COLUMN_LINES = 3, FORM_ROWS = 3;
/** A receipt: text at most this many characters wide; a narrow column at least this much taller than wide is one too. */
export const RECEIPT_CHARS = 48, RECEIPT_TALL = 1.5;

const med = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]!; };
const bound = (bs: Box[]): Box => ({ x0: Math.min(...bs.map(b => b.x0)), y0: Math.min(...bs.map(b => b.y0)), x1: Math.max(...bs.map(b => b.x1)), y1: Math.max(...bs.map(b => b.y1)) });

/** Gutter centres inside region r of the text ink t (1 = ink), with character width cw. */
export function gutters(t: Bin, r: Box, cw: number): number[] {
  const W = Math.max(2, Math.round(GUTTER_WIDTH * cw));
  const x0 = Math.max(0, Math.floor(r.x0)), x1 = Math.min(t.w, Math.ceil(r.x1)), y0 = Math.max(0, Math.floor(r.y0)), y1 = Math.min(t.h, Math.ceil(r.y1));
  // Rows with ink, and the text's top and bottom within the region.
  let top = -1, bot = -1;
  const colInk = new Int32Array(x1 - x0 + 1);
  for (let y = y0; y < y1; y++) {
    let any = false;
    for (let x = x0; x < x1; x++) if (t.d[y * t.w + x]) { any = true; break; }
    if (any) { if (top < 0) top = y; bot = y + 1; }
  }
  if (top < 0 || x1 - x0 < 3 * W) return [];
  const H = bot - top, need = GUTTER_RUN * H;
  // For each row, a prefix sum of ink across x; a window [x, x+W) is white on a row when its sum is 0.
  const pw = x1 - x0 + 1, pre = new Int32Array((bot - top) * pw);
  for (let y = top; y < bot; y++) {
    const o = (y - top) * pw, row = y * t.w;
    for (let x = x0; x < x1; x++) pre[o + x - x0 + 1] = pre[o + x - x0]! + (t.d[row + x] ? 1 : 0);
  }
  for (let x = x0; x < x1; x++) for (let y = top; y < bot; y++) if (t.d[y * t.w + x]) { colInk[x - x0]!++; }
  // Ink left and right of a position (columns of ink), so a strip at the region's margin is not a gutter.
  const left = new Int32Array(pw), right = new Int32Array(pw + 1);
  for (let i = 0; i < x1 - x0; i++) left[i + 1] = left[i]! + colInk[i]!;
  for (let i = x1 - x0 - 1; i >= 0; i--) right[i] = right[i + 1]! + colInk[i]!;
  const total = left[x1 - x0]!, ok: boolean[] = [];
  for (let x = x0; x + W <= x1; x++) {
    let run = 0, best = 0;
    for (let y = top; y < bot; y++) {
      const o = (y - top) * pw;
      if (pre[o + x - x0 + W]! - pre[o + x - x0]! === 0) { run++; if (run > best) best = run; } else run = 0;
    }
    const l = left[x - x0]!, rr = right[x - x0 + W]!;
    ok.push(best >= need && l >= 0.1 * total && rr >= 0.1 * total);
  }
  const out: number[] = [];
  for (let i = 0; i < ok.length;) {
    if (!ok[i]) { i++; continue; }
    let j = i; while (j < ok.length && ok[j]) j++;
    out.push(x0 + Math.round((i + j - 1) / 2) + W / 2);
    i = j;
  }
  return out;
}

/** Lines split by their widest gap when it is at least two character widths: left part, right part, where the right
 *  part starts and ends. */
export function splitRows(pieces: Box[], cw: number) {
  return toLines(pieces).map(line => {
    let at = -1, gap = 0;
    for (let i = 1; i < line.length; i++) { const g = line[i]!.x0 - Math.max(...line.slice(0, i).map(b => b.x1)); if (g > gap) { gap = g; at = i; } }
    return gap >= GUTTER_WIDTH * cw ? { left: line.slice(0, at), right: line.slice(at), x: line[at]!.x0, x1: Math.max(...line.map(b => b.x1)), lx: line[0]!.x0 } : null;
  }).filter((r): r is { left: Box[]; right: Box[]; x: number; x1: number; lx: number } => !!r);
}

/** Form: at least FORM_ROWS split lines whose values start at one edge (within a character width), and whose labels
 *  start at one edge too or read as labels and values (plan.ts labelValue: colons, or short values). */
export function isForm(pieces: Box[], L: number, cw: number): boolean {
  const rows = splitRows(pieces, cw);
  if (rows.length < FORM_ROWS) return false;
  let best: typeof rows = [];
  for (const r of rows) { const s = rows.filter(q => Math.abs(q.x - r.x) <= cw); if (s.length > best.length) best = s; }
  if (best.length < FORM_ROWS) return false;
  const lx = [...best.map(r => r.lx)].sort((a, b) => a - b), aligned = best.filter(r => Math.abs(r.lx - lx[lx.length >> 1]!) <= cw).length >= FORM_ROWS;
  return aligned || labelValue(best.flatMap(r => r.left), best.flatMap(r => r.right), L, cw);
}

/** Receipt: text at most RECEIPT_CHARS characters wide with at least FORM_ROWS lines ending in a short part (ten
 *  characters or less: an amount) flush with the text's right edge; or a narrow column much taller than wide. */
export function isReceipt(pieces: Box[], area: Box, cw: number): boolean {
  const w = area.x1 - area.x0;
  if (w > RECEIPT_CHARS * cw) return false;
  if (area.y1 - area.y0 >= RECEIPT_TALL * w) return true;
  return splitRows(pieces, cw).filter(r => Math.abs(r.x1 - area.x1) <= cw && r.x1 - r.x <= 10 * cw).length >= FORM_ROWS;
}

/** The route for a page plan: t is the text ink on the layout copy, cards the plan's cards there, marks the boxes of
 *  the codes and photos it found, L its letter height. */
export function routeOf(t: Bin, cards: Box[], marks: Box[], L: number, charW: number): Route {
  const all = components(t).map(b => ({ x0: b.x0, y0: b.y0, x1: b.x1 + 1, y1: b.y1 + 1 }));
  const pieces = all.filter(b => b.y1 - b.y0 <= 3 * L && b.x1 - b.x0 <= 3 * L);
  const narrow = pieces.filter(b => b.x1 - b.x0 <= 1.5 * L && b.y1 - b.y0 >= 0.5 * L);
  const cw = Math.max(2, med(narrow.map(b => b.x1 - b.x0)) || charW || 0.55 * L);
  const base = { letter: L, charW: cw };
  const area = pieces.length ? bound(pieces) : { x0: 0, y0: 0, x1: t.w, y1: t.h };
  const card = marks.length > 0;
  const receipt = !card && isReceipt(pieces, area, cw);
  const regions = cards.length ? cards : [area];
  let gut = 0, columns = 0;
  for (const r of regions) {
    const gs = gutters(t, r, cw);
    if (!gs.length) continue;
    gut += gs.length;
    const inR = pieces.filter(b => (b.x0 + b.x1) / 2 >= r.x0 && (b.x0 + b.x1) / 2 < r.x1 && (b.y0 + b.y1) / 2 >= r.y0 && (b.y0 + b.y1) / 2 < r.y1);
    const cuts = [r.x0, ...gs, r.x1];
    let n = 0;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const part = inR.filter(b => (b.x0 + b.x1) / 2 >= cuts[i]! && (b.x0 + b.x1) / 2 < cuts[i + 1]!);
      if (toLines(part).length >= COLUMN_LINES) n++;
    }
    columns = Math.max(columns, n);
  }
  const form = !card && isForm(pieces, L, cw);
  const f = { ...base, gutters: gut, columns, form, card, receipt };
  if (card) return { path: 'classic', reason: 'card (code or photo found)', ...f };
  if (receipt) return { path: 'classic', reason: 'receipt (narrow, tall text)', ...f };
  if (gut >= 1 && columns >= 2) return { path: 'column', reason: `${gut} gutter${gut === 1 ? '' : 's'}, ${columns} columns of ${COLUMN_LINES}+ lines`, ...f };
  if (form) return { path: 'column', reason: 'form (label: value rows, aligned values)', ...f };
  return { path: 'classic', reason: gut ? `${gut} gutter${gut === 1 ? '' : 's'} but under 2 columns of ${COLUMN_LINES}+ lines` : 'single column (no gutter)', ...f };
}
