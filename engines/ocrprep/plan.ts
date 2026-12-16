// The column path's page plan (OCR column layout fix, Sebin 12-16). Our own code, no model. Runs once per page, on
// the page the clean-up made (engines/ocrprep/prep.ts: enlarged, straightened, lighting evened):
//  1. Binarise once (Sauvola) for the whole page; every crop comes from this one image, never thresholded again.
//  2. Ruled lines (borders, boxes, dashed cut lines) by long runs of ink; they become cut positions and leave the ink.
//  3. Pictures and codes: pieces of ink taller and wider than 2.5 letters, with what touches them. Each region is a
//     photo when much of it is mid grey on the page, else a code (QR or barcode: black and white only).
//  4. Cards: the page is split along ruled lines across it and white bands at least three letters high, so the four
//     faces of an ID sheet are read one by one.
//  5. Blocks inside each card: XY-cut (Nagy and Seth, 1984) to depth 3. A cut down the page needs a white gap of two
//     character widths, a cut across it 1.5 times the median gap between lines; a gap is never a cut where it would
//     leave a part narrower than six characters, or where it splits labels from their values (lines that pair up row by
//     row, with the labels ending in a colon or the values short). Cuts are made only in white gaps between whole
//     pieces of ink, so no letter is ever cut.
//  6. Lines and words in each block; a word with a headline across its top (shirorekha) is Devanagari, others Latin.
//     A block's lines are split into runs of one script, so no run is read with two languages at once.
import { components, rules as findRules, sauvola, touching, type Bin, type Box as PBox, type Gray } from './prep';
import type { Box, Rule } from './xycut';
import { findQRs } from './finder';

export type Script = 'latin' | 'deva';
export type Run = { box: Box; script: Script | null };
export type PlanLine = { box: Box; runs: Run[] };
export type PlanBlock = { kind: 'text' | 'qr' | 'photo'; box: Box; card: number; lines: PlanLine[]; script: Script | 'mixed' | null };
/** text: the page's text ink only (rules, codes, pictures and specks taken out), 1 = ink; what every crop is cut from. */
/** page: the text ink plus the ruled lines, what the whole-page read reads. */
export type Plan = { blocks: PlanBlock[]; cards: Box[]; rules: Rule[]; letter: number; charW: number; lineGap: number; text: Bin; page: Bin; /** A line taken off letters that stood on it: white on the page read. */ cut?: Bin };

/** XY-cut depth inside a card (Sebin 12-16). */
export const MAX_DEPTH = 3;
const odd = (n: number) => Math.round(n) | 1;
const bound = (bs: Box[]): Box => ({ x0: Math.min(...bs.map(b => b.x0)), y0: Math.min(...bs.map(b => b.y0)), x1: Math.max(...bs.map(b => b.x1)), y1: Math.max(...bs.map(b => b.y1)) });
const med = (a: number[], f = 0) => { if (!a.length) return f; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]!; };
const yOver = (a: Box, b: Box) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
const xOver = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
const box = (b: PBox): Box => ({ x0: b.x0, y0: b.y0, x1: b.x1 + 1, y1: b.y1 + 1 });

/** White gaps between intervals, as [from, to]. */
function gaps(spans: [number, number][]): [number, number][] {
  const s = [...spans].sort((a, b) => a[0] - b[0]), out: [number, number][] = [];
  let end = -Infinity;
  for (const [a, b] of s) { if (end > -Infinity && a > end) out.push([end, a]); end = Math.max(end, b); }
  return out;
}

/** Pieces grouped into lines: pieces whose vertical extents overlap by half the smaller height join one line. */
export function toLines(bs: Box[]): Box[][] {
  const s = [...bs].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1)), lines: { b: Box; items: Box[] }[] = [];
  for (const p of s) {
    const l = lines.find(q => yOver(q.b, p) >= 0.5 * Math.min(q.b.y1 - q.b.y0, p.y1 - p.y0));
    if (l) { l.items.push(p); l.b = bound([l.b, p]); } else lines.push({ b: p, items: [p] });
  }
  // A small mark that rode in on its own (a dot, a vowel sign above the headline) joins the line it touches.
  return lines.sort((a, b) => a.b.y0 - b.b.y0).map(l => l.items.sort((a, b) => a.x0 - b.x0));
}

/** Whether a line ends in a colon: its last two marks are small, one above the other. */
export function endsWithColon(line: Box[], L: number): boolean {
  const small = line.filter(b => b.x1 - b.x0 <= 0.35 * L && b.y1 - b.y0 <= 0.35 * L);
  if (small.length < 2) return false;
  const maxX = Math.max(...line.map(b => b.x1));
  const tail = small.filter(b => b.x1 >= maxX - 0.4 * L);
  return tail.some(a => tail.some(b => b !== a && xOver(a, b) > 0 && b.y0 >= a.y1));
}

/** Whether two side-by-side parts are labels and their values: their lines pair up row by row, and the labels end in
 *  colons or the values are short (ten characters or less), as in a form or a receipt. Two columns of prose don't. */
export function labelValue(left: Box[], right: Box[], L: number, charW: number): boolean {
  const ll = toLines(left), rl = toLines(right);
  if (ll.length < 2 || rl.length < 2) return false;
  const lb = ll.map(bound), rb = rl.map(bound);
  const paired = (a: Box[], b: Box[]) => a.filter(x => b.some(y => yOver(x, y) >= 0.5 * Math.min(x.y1 - x.y0, y.y1 - y.y0))).length / a.length;
  if (paired(lb, rb) < 0.6 || paired(rb, lb) < 0.6) return false;
  const colons = ll.filter(l => endsWithColon(l, L)).length / ll.length;
  return colons >= 0.5 || med(rb.map(b => b.x1 - b.x0)) <= 10 * charW;
}

type Unit = { b: Box; kind: 'text' | 'qr' | 'photo' };

/** The blocks of one card by XY-cut, in reading order; each block is a list of unit indices. */
export function cutCard(units: Unit[], ids: number[], o: { L: number; charW: number; lineGap: number; rules: Rule[] }): number[][] {
  const out: number[][] = [];
  const cut = (ids: number[], depth: number) => {
    if (ids.length <= 1 || depth >= MAX_DEPTH) { if (ids.length) out.push(ids); return; }
    const R = bound(ids.map(i => units[i]!.b)), c = (i: number, ax: 'x' | 'y') => ax === 'x' ? (units[i]!.b.x0 + units[i]!.b.x1) / 2 : (units[i]!.b.y0 + units[i]!.b.y1) / 2;
    const split = (ax: 'x' | 'y', at: number[]) => {
      const parts: number[][] = Array.from({ length: at.length + 1 }, () => []);
      for (const i of ids) { const v = c(i, ax); let k = 0; while (k < at.length && v > at[k]!) k++; parts[k]!.push(i); }
      return parts.filter(p => p.length);
    };
    // Ruled lines across most of the region cut first: all such lines across, else all such lines down.
    for (const ax of ['y', 'x'] as const) {
      const at = o.rules.filter(r => ax === 'y'
        ? r.dir === 'h' && (r.y0 + r.y1) / 2 > R.y0 && (r.y0 + r.y1) / 2 < R.y1 && xOver(r, R) >= 0.8 * (R.x1 - R.x0)
        : r.dir === 'v' && (r.x0 + r.x1) / 2 > R.x0 && (r.x0 + r.x1) / 2 < R.x1 && yOver(r, R) >= 0.8 * (R.y1 - R.y0))
        .map(r => ax === 'y' ? (r.y0 + r.y1) / 2 : (r.x0 + r.x1) / 2).sort((a, b) => a - b);
      const parts = split(ax, at);
      if (parts.length > 1) { for (const p of parts) cut(p, depth + 1); return; }
    }
    // White gaps down the page: two character widths or more; none that leaves a part under six characters wide or
    // splits labels from values.
    let gx = gaps(ids.map(i => [units[i]!.b.x0, units[i]!.b.x1])).filter(([a, b]) => b - a >= 2 * o.charW).map(([a, b]) => (a + b) / 2);
    for (let changed = true; changed && gx.length;) {
      changed = false;
      const parts = split('x', gx);
      for (let k = 0; k < parts.length && !changed; k++) {
        const pb = bound(parts[k]!.map(i => units[i]!.b));
        const text = (p: number[]) => p.filter(i => units[i]!.kind === 'text').map(i => units[i]!.b);
        const narrow = pb.x1 - pb.x0 < 6 * o.charW && parts[k]!.some(i => units[i]!.kind === 'text');
        const lv = k + 1 < parts.length && labelValue(text(parts[k]!), text(parts[k + 1]!), o.L, o.charW);
        if (narrow || lv) {
          // Drop the gap next to the part (the right one, or the left one for the last part).
          gx = gx.filter((_, j) => j !== (lv ? k : Math.min(k, gx.length - 1)));
          changed = true;
        }
      }
    }
    if (gx.length) {
      // Section breaks first: where every column has a gap much taller than its own paragraph gaps, and those gaps
      // overlap, the page is cut across there into bands, each read column by column (a heading over a pair of columns).
      const yg = (p: number[]) => gaps(p.map(i => [units[i]!.b.y0, units[i]!.b.y1]));
      const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
      const big = split('x', gx).map(p => {
        const g = yg(p), all = g.map(([a, b]) => b - a), para = all.length ? all.filter(v => v >= 1.5 * med(all)) : [];
        const need = para.length ? 1.8 * med(para) : Math.max(3 * o.L, all.length ? 1.8 * med(all) : 0);
        return g.filter(([a, b]) => b - a >= Math.max(need, 2 * o.L));
      });
      let band: number[] = [];
      if (big.length > 1) for (const [a0, b0] of big[0]!) {
        let a = a0, b = b0;
        for (const g of big.slice(1)) { const m = g.find(([c, d]) => Math.min(b, d) > Math.max(a, c)); if (!m) { a = b; break; } a = Math.max(a, m[0]); b = Math.min(b, m[1]); }
        if (b > a) band.push((a + b) / 2);
      }
      band = band.filter(y => !ids.some(i => units[i]!.b.y0 < y && units[i]!.b.y1 > y));
      if (band.length) { for (const p of split('y', band)) cut(p, depth + 1); return; }
      for (const p of split('x', gx)) cut(p, depth + 1);
      return;
    }
    const gy = gaps(ids.map(i => [units[i]!.b.y0, units[i]!.b.y1])).filter(([a, b]) => b - a >= 1.5 * o.lineGap).map(([a, b]) => (a + b) / 2);
    if (gy.length) { for (const p of split('y', gy)) cut(p, depth + 1); return; }
    out.push(ids);
  };
  cut(ids, 0);
  return out;
}

/** Cards: the page split along ruled lines across nearly all of it (a card's top and bottom border) and white bands
 *  at least three letters high and twice the usual gap between lines, as long as one is left. Each card is a list of
 *  unit indices, top to bottom. */
export function cards(units: Unit[], rules: Rule[], L: number, lineGap = 0): number[][] {
  const out: number[][] = [];
  const go = (ids: number[]) => {
    if (ids.length <= 1) { if (ids.length) out.push(ids); return; }
    const R = bound(ids.map(i => units[i]!.b)), cy = (i: number) => (units[i]!.b.y0 + units[i]!.b.y1) / 2;
    const at = [
      ...rules.filter(r => r.dir === 'h' && (r.y0 + r.y1) / 2 > R.y0 && (r.y0 + r.y1) / 2 < R.y1 && xOver(r, R) >= 0.9 * (R.x1 - R.x0)).map(r => (r.y0 + r.y1) / 2),
      ...gaps(ids.map(i => [units[i]!.b.y0, units[i]!.b.y1])).filter(([a, b]) => b - a >= Math.max(3 * L, 2 * lineGap)).map(([a, b]) => (a + b) / 2),
    ].sort((a, b) => a - b);
    for (const y of at) {
      const a = ids.filter(i => cy(i) < y), z = ids.filter(i => cy(i) >= y);
      if (a.length && z.length) { go(a); go(z); return; }
    }
    out.push(ids);
  };
  go(units.map((_, i) => i));
  return out;
}

/** Whether a word (its pieces, with their labels) has a headline: one row in its top two fifths where a single run of
 *  ink crosses three quarters of the word. Devanagari words hang from one; Latin words, made of separate letters,
 *  don't. */
function headline(word: Box, labels: Set<number>, lab: Int32Array, w: number, L: number): boolean {
  const bw = word.x1 - word.x0, bh = word.y1 - word.y0;
  if (bw < 0.8 * L) return false;
  for (let y = word.y0; y < word.y0 + Math.max(1, Math.round(bh * 0.4)); y++) {
    let run = 0, best = 0;
    for (let x = word.x0; x < word.x1; x++) { if (labels.has(lab[y * w + x]!)) { run++; if (run > best) best = run; } else run = 0; }
    if (best >= 0.75 * bw) return true;
  }
  return false;
}

/** The page plan (see the head of this file). `g`: the cleaned grey page; `L`: its letter height; `extra`: ruling lines
 *  the clean-up already took out; `photo` is kept for callers and no longer changes the threshold. */
/** A picture region is labelled [photo] only when it is at least this share of its card (the face on an ID card; Sebin 12-16). */
export const PHOTO_SHARE = 0.08;
/** A square, dense black-and-white block at least this many pixels a side (in the image as given) is a code: [QR]. */
export const QR_SIDE = 40;

/** What a non-text region is (Sebin 12-16, item b): 'qr' for a square, dense black-and-white block at least QR_SIDE a side
 *  in the image as given (scale: plan pixels per given pixel), even on a tiny image; 'photo' for a picture at least
 *  PHOTO_SHARE of its card with a wide spread of greys; null (no label) for anything else, such as a logo, an emblem or a
 *  coloured band. Regions here already hold no lines of text. */
export function regionKind(g: Gray, b: Box, card: Box, scale = 1, codes: Set<Box> = new Set()): 'qr' | 'photo' | null {
  if (codes.has(b)) return 'qr';
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  if (bw < 2 || bh < 2) return null;
  const at = (x: number, y: number) => g.d[y * g.w + x]!;
  // Code: square, dark between 30% and 70%, and many dark/light changes across rows and down columns (modules).
  if (Math.min(bw, bh) >= QR_SIDE * scale && Math.max(bw, bh) <= 1.25 * Math.min(bw, bh)) {
    let dark = 0, n = 0, tr = 0, tc = 0;
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) { n++; if (at(x, y) < 128) dark++; }
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0 + 1; x < b.x1; x++) if ((at(x, y) < 128) !== (at(x - 1, y) < 128)) tr++;
    for (let x = b.x0; x < b.x1; x++) for (let y = b.y0 + 1; y < b.y1; y++) if ((at(x, y) < 128) !== (at(x, y - 1) < 128)) tc++;
    const share = dark / n, perRow = tr / bh, perCol = tc / bw;
    if (share >= 0.3 && share <= 0.7 && perRow >= 8 && perCol >= 8) return 'qr';
  }
  // Photo: big enough on its card, a fifth or more mid grey, and a wide spread of greys (a flat band or logo has little).
  const cardArea = Math.max(1, (card.x1 - card.x0) * (card.y1 - card.y0));
  if ((bw * bh) / cardArea < PHOTO_SHARE) return null;
  let mid = 0, n = 0, sum = 0, sq = 0;
  for (let y = b.y0; y < b.y1; y += 2) for (let x = b.x0; x < b.x1; x += 2) { const v = at(x, y); n++; sum += v; sq += v * v; if (v > 60 && v < 195) mid++; }
  const sd = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2));
  return mid / n >= 0.2 && sd >= 25 ? 'photo' : null;
}

export function planPage(g: Gray, L0: number, extra: Rule[] = [], photo = false, scale = 1): Plan {
  const L = Math.max(6, L0), { w, h } = g;
  // 1. One threshold for the page.
  // No blur here: prepare() already denoised, and a second blur fattens small strokes (Devanagari became blobs).
  void photo;
  const bin = sauvola(g, odd(Math.max(15, 2 * L)));
  // 2. Ruled lines: long runs (dashes bridged), thin, clear of text; a Devanagari headline has letters hanging from it.
  const tr = findRules(bin, Math.max(L * 6, Math.round(Math.min(w, h) / 12)), Math.max(2, Math.round(L * 0.7)));
  const thin = Math.max(4, Math.round(L / 4));
  const hanging = (q: { at: number; from: number; to: number }) => {
    let runs = 0, inRun = false;
    for (let x = q.from; x <= q.to; x++) { const y = q.at + 2, ink = y < h ? bin.d[y * w + x]! : 0; if (ink && !inRun) runs++; inRun = !!ink; }
    return runs / Math.max(1, (q.to - q.from + 1) / L) >= 0.3;
  };
  const solid = (q: { at: number; from: number; to: number; top?: number }) => {
    let ink = 0;
    for (let y = q.from; y <= q.to; y++) { let any = 0; for (let x = q.top ?? q.at; x <= q.at; x++) any |= bin.d[y * w + x]!; ink += any; }
    return ink >= 0.8 * (q.to - q.from + 1);
  };
  // A thick line across most of the page is a border between stacked cards (two card edges touching), not text.
  const keep = (q: { at: number; from: number; to: number; thick?: number; top?: number }, hor: boolean) =>
    ((q.thick ?? 1) <= thin || (hor && q.to - q.from + 1 >= 0.8 * w && (q.thick ?? 1) <= 3 * thin)) && touching(bin, q, hor) < 0.25 && !(hor && hanging(q));
  const rules: Rule[] = [...extra];
  const d = bin.d.slice();
  for (const q of tr.hor.filter(q => keep(q, true))) {
    rules.push({ dir: 'h', x0: q.from, x1: q.to + 1, y0: q.top ?? q.at, y1: q.at + 1 });
    for (let y = Math.max(0, (q.top ?? q.at) - 1); y <= Math.min(h - 1, q.at + 1); y++) d.fill(0, y * w + q.from, y * w + q.to + 1);
  }
  for (const q of tr.ver.filter(q => keep(q, false) && solid(q))) {
    rules.push({ dir: 'v', x0: q.top ?? q.at, x1: q.at + 1, y0: q.from, y1: q.to + 1 });
    for (let x = Math.max(0, (q.top ?? q.at) - 1); x <= Math.min(w - 1, q.at + 1); x++) for (let y = q.from; y <= q.to; y++) d[y * w + x] = 0;
  }
  // 3. Pieces of ink; specks out; frames to rules; pictures and codes out with whatever touches them.
  const lab = new Int32Array(w * h);
  const all = components({ w, h, d }, lab);
  const ids = all.map((_, i) => i).filter(i => all[i]!.n >= Math.max(3, (L * L) / 120));
  const large = ids.filter(i => { const b = all[i]!; return b.y1 - b.y0 + 1 > 2.5 * L && b.x1 - b.x0 + 1 > 2.5 * L; });
  const frame = (b: PBox) => b.n <= 2 * (b.x1 - b.x0 + b.y1 - b.y0 + 2) * thin && b.x1 - b.x0 + 1 > 6 * L && b.y1 - b.y0 + 1 > 6 * L;
  for (const i of large.filter(i => frame(all[i]!))) {
    const b = all[i]!;
    rules.push({ dir: 'h', x0: b.x0, x1: b.x1 + 1, y0: b.y0, y1: b.y0 + 1 }, { dir: 'h', x0: b.x0, x1: b.x1 + 1, y0: b.y1, y1: b.y1 + 1 },
      { dir: 'v', x0: b.x0, x1: b.x0 + 1, y0: b.y0, y1: b.y1 + 1 }, { dir: 'v', x0: b.x1, x1: b.x1 + 1, y0: b.y0, y1: b.y1 + 1 });
  }
  // Grey areas with a line of letters in them are shaded paper (a photo of a page), not pictures.
  // Letters: letter-sized pieces that are not solid squares (a code's modules are). A grey area or a large blot with a
  // line of four or more letters in it is shaded paper or a smudge on a photographed page, not a picture.
  const letters = ids.filter(i => { const b = all[i]!, bh = b.y1 - b.y0 + 1, bw = b.x1 - b.x0 + 1; return bh >= 0.5 * L && bh <= 1.5 * L && bw <= 1.5 * L && b.n < 0.75 * bw * bh; });
  const wordy = (a: Box) => {
    const inside = letters.filter(i => { const b = all[i]!, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= a.x0 && cx < a.x1 && cy >= a.y0 && cy < a.y1; }).map(i => box(all[i]!));
    return toLines(inside).some(l => l.length >= 4);
  };
  const regions: Box[] = [...large.filter(i => !frame(all[i]!)).map(i => box(all[i]!)), ...greyAreas(g, L)];
  let text = ids.filter(i => !large.includes(i));
  for (let changed = true; changed;) {
    changed = false;
    const m = L / 3;
    for (const db of regions) {
      const ins = text.filter(i => { const b = all[i]!; return b.x0 < db.x1 + m && b.x1 + 1 > db.x0 - m && b.y0 < db.y1 + m && b.y1 + 1 > db.y0 - m; });
      if (!ins.length) continue;
      text = text.filter(i => !ins.includes(i));
      for (const i of ins) { const b = all[i]!; db.x0 = Math.min(db.x0, b.x0); db.y0 = Math.min(db.y0, b.y0); db.x1 = Math.max(db.x1, b.x1 + 1); db.y1 = Math.max(db.y1, b.y1 + 1); }
      changed = true;
    }
  }
  // Regions that overlap are one.
  for (let changed = true; changed;) {
    changed = false;
    for (let a = 0; a < regions.length && !changed; a++) for (let b = a + 1; b < regions.length && !changed; b++) {
      if (xOver(regions[a]!, regions[b]!) > 0 && yOver(regions[a]!, regions[b]!) > 0) { regions[a] = bound([regions[a]!, regions[b]!]); regions.splice(b, 1); changed = true; }
    }
  }
  // Checked after the regions took in what touched them, so a blot that swallowed a line of letters gives it back.
  for (let k = regions.length - 1; k >= 0; k--) {
    const a = regions[k]!;
    if (!wordy(a)) continue;
    regions.splice(k, 1);
    const back = ids.filter(i => !large.includes(i) && !text.includes(i) && (() => { const b = all[i]!, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= a.x0 && cx < a.x1 && cy >= a.y0 && cy < a.y1; })());
    text = [...text, ...back].sort((x, y) => x - y);
  }
  // QR codes by their three finder squares (Sebin 12-16, item 1): on a small card a code's modules come out letter-sized
  // and were read as text, or the code split into two "photos". The code's square is a region whatever its pieces were,
  // and every piece whose centre lies in it leaves the text before anything is read.
  const codes = new Set<Box>();
  for (const q of findQRs(g, QR_SIDE * scale * 0.85)) {
    const inQ = (b: PBox | Box) => { const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= q.x0 && cx < q.x1 && cy >= q.y0 && cy < q.y1; };
    text = text.filter(i => !inQ(all[i]!));
    for (let k = regions.length - 1; k >= 0; k--) {
      const r = regions[k]!, ov = Math.max(0, Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0)) * Math.max(0, Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0));
      if (ov >= 0.5 * (r.x1 - r.x0) * (r.y1 - r.y0)) regions.splice(k, 1);
    }
    const box = { x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1 };
    regions.push(box); codes.add(box);
  }
  // A rounded corner left where two rules end.
  const ends = rules.flatMap(q => q.dir === 'h' ? [[q.x0, (q.y0 + q.y1) / 2], [q.x1, (q.y0 + q.y1) / 2]] : [[(q.x0 + q.x1) / 2, q.y0], [(q.x0 + q.x1) / 2, q.y1]]);
  text = text.filter(i => { const b = all[i]!; return !(b.x1 - b.x0 <= 1.2 * L && b.y1 - b.y0 <= 1.2 * L && ends.some(([x, y]) => x! >= b.x0 - 0.6 * L && x! <= b.x1 + 0.6 * L && y! >= b.y0 - 0.6 * L && y! <= b.y1 + 0.6 * L)); });
  // Line-like pieces (a picture's or box's edge: eight times longer than thick, longer than two letters) are no text.
  const lineLike = (b: PBox) => { const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1; return Math.max(bw, bh) >= 8 * Math.min(bw, bh) && Math.max(bw, bh) > 2 * L; };
  // Letters that touch such a line (a card's edge or an underline at the image's edge) are part of its piece; they come
  // back as pieces of their own once the line's long runs are taken out (Sebin 12-16, item 5: "MASKED SAMPLE" flush
  // with the card's edge was dropped with the edge). The line stays out.
  let cut: Uint8Array | null = null;
  for (const i of text.filter(i => lineLike(all[i]!))) {
    const b = all[i]!, bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, hor = bw >= bh;
    if (Math.min(bw, bh) < 0.5 * L) continue; // a bare line: nothing to give back
    const sub = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (lab[(b.y0 + y) * w + b.x0 + x] === i + 1) sub[y * bw + x] = 1;
    // Long runs along the line (two letters or more) are the line.
    const n = hor ? bh : bw, len = hor ? bw : bh, at = (a: number, c: number) => hor ? a * bw + c : c * bw + a;
    for (let a = 0; a < n; a++) {
      let st = -1;
      for (let c = 0; c <= len; c++) {
        const on = c < len && sub[at(a, c)];
        if (on && st < 0) st = c;
        if (!on && st >= 0) { if (c - st >= 2 * L) for (let k = st; k < c; k++) { const q = at(a, k); sub[q] = 0; (cut ??= new Uint8Array(w * h))[(b.y0 + Math.floor(q / bw)) * w + b.x0 + (q % bw)] = 1; } st = -1; }
      }
    }
    const sl = new Int32Array(bw * bh);
    components({ w: bw, h: bh, d: sub }, sl).forEach((pc, k) => {
      if (pc.n < Math.max(3, (L * L) / 120) || Math.max(pc.y1 - pc.y0 + 1, pc.x1 - pc.x0 + 1) < 0.4 * L) return;
      // A new piece on the page: its pixels get their own label, so its ink is kept as text.
      const id = all.length;
      for (let y = pc.y0; y <= pc.y1; y++) for (let x = pc.x0; x <= pc.x1; x++) if (sl[y * bw + x] === k + 1) lab[(b.y0 + y) * w + b.x0 + x] = id + 1;
      all.push({ x0: b.x0 + pc.x0, y0: b.y0 + pc.y0, x1: b.x0 + pc.x1, y1: b.y0 + pc.y1, n: pc.n });
      text.push(id);
    });
  }
  text = text.filter(i => !lineLike(all[i]!));
  const tb = text.map(i => box(all[i]!));
  // Sizes: a character's width (single letters: no wider than tall), the gap between lines.
  const charW = med(tb.filter(b => b.y1 - b.y0 >= 0.5 * L && b.y1 - b.y0 <= 1.3 * L && b.x1 - b.x0 <= 1.2 * L).map(b => b.x1 - b.x0), 0.55 * L) || 0.55 * L;
  const lines = toLines(tb).map(bound), lg: number[] = [];
  for (let k = 0; k < lines.length; k++) for (let j = k + 1; j < lines.length; j++) {
    if (xOver(lines[k]!, lines[j]!) <= 0) continue;
    const gap = lines[j]!.y0 - lines[k]!.y1;
    if (gap > 0) lg.push(gap);
    break;
  }
  const lineGap = Math.max(2, med(lg, 0.6 * L));
  // 4–5. Cards, then blocks.
  const units: Unit[] = [...tb.map(b => ({ b, kind: 'text' as const })), ...regions.map(b => ({ b, kind: 'qr' as const }))];
  // A region is a photo when a fifth or more of it is mid grey on the cleaned page; codes are black and white.
  for (const u of units) if (u.kind !== 'text') {
    let mid = 0, n = 0;
    for (let y = u.b.y0; y < u.b.y1; y += 2) for (let x = u.b.x0; x < u.b.x1; x += 2) { const v = g.d[y * w + x]!; n++; if (v > 60 && v < 195) mid++; }
    u.kind = mid / Math.max(1, n) >= 0.2 ? 'photo' : 'qr';
  }
  const textInk = new Uint8Array(w * h), keepLab = new Set(text.map(i => i + 1));
  for (let p = 0; p < d.length; p++) if (keepLab.has(lab[p]!)) textInk[p] = 1;
  // The whole-page read gets the text ink plus the ruled lines taken out in step 2: without them Tesseract lost the
  // decimals of a receipt's price column (150.00 read as "150."). Codes, pictures, frames and specks stay out.
  const pageInk = textInk.slice();
  for (let p = 0; p < d.length; p++) if (bin.d[p] && !d[p]) pageInk[p] = 1;
  const labOf = new Map(tb.map((b, k) => [b, text[k]! + 1]));
  const cs = cards(units, rules, L, lineGap), blocks: PlanBlock[] = [], cardBoxes: Box[] = [];
  cs.forEach((card, ci) => {
    const cb = bound(card.map(i => units[i]!.b));
    cardBoxes.push(cb);
    // Sebin 12-16 (item b): each non-text region is a code, a photo or nothing; nothing gets no block and no label.
    const kindOf = new Map(card.filter(i => units[i]!.kind !== 'text').map(i => [i, regionKind(g, units[i]!.b, cb, scale, codes)] as const));
    for (const leaf of cutCard(units, card, { L, charW, lineGap, rules })) {
      const t = leaf.filter(i => units[i]!.kind === 'text'), nt = leaf.filter(i => units[i]!.kind !== 'text' && kindOf.get(i));
      const tbx = t.length ? bound(t.map(i => units[i]!.b)) : null;
      const before = nt.filter(i => !tbx || units[i]!.b.y0 < tbx.y0), after = nt.filter(i => !before.includes(i));
      const region = (i: number): PlanBlock => ({ kind: kindOf.get(i)!, box: units[i]!.b, card: ci, lines: [], script: null });
      blocks.push(...before.map(region));
      if (t.length) blocks.push(textBlock(t.map(i => units[i]!.b), ci));
      blocks.push(...after.map(region));
    }
  });
  function textBlock(pieces: Box[], card: number): PlanBlock {
    const ls: PlanLine[] = toLines(pieces).map(line => {
      // Words: pieces less than a third of a letter apart.
      const words: Box[][] = [];
      for (const p of line) { const wd = words[words.length - 1]; if (wd && p.x0 - Math.max(...wd.map(q => q.x1)) < 0.33 * L) wd.push(p); else words.push([p]); }
      const ws = words.map(wd => { const b = bound(wd); return { b, script: (wd.length && headline(b, new Set(wd.map(q => labOf.get(q)!)), lab, w, L) ? 'deva' : /* letters, not digits or marks */ (b.y1 - b.y0 >= 0.5 * L ? 'latin' : null)) as Script | null }; });
      // A word without a headline among Devanagari words (a digit, a danda, a short word under the line) stays in its run.
      const runs: Run[] = [];
      for (const wd of ws) {
        const last = runs[runs.length - 1];
        if (last && (wd.script === null || last.script === wd.script || last.script === null)) { last.box = bound([last.box, wd.b]); if (last.script === null) last.script = wd.script; } else runs.push({ box: wd.b, script: wd.script });
      }
      // Latin "words" of one letter between Devanagari words are pieces of a word (a vowel sign standing apart).
      const merged: Run[] = [];
      for (const r of runs) { const last = merged[merged.length - 1]; if (last && r.script === 'latin' && r.box.x1 - r.box.x0 < 1.2 * L && last.script === 'deva') { last.box = bound([last.box, r.box]); continue; } merged.push(r); }
      return { box: bound(line), runs: merged };
    });
    const scripts = new Set(ls.flatMap(l => l.runs.map(r => r.script)).filter(Boolean));
    return { kind: 'text', box: bound(pieces), card, lines: ls, script: scripts.size > 1 ? 'mixed' : ([...scripts][0] as Script | undefined) ?? null };
  }
  // A line given back letters only counts when some letter came back (cut marks it then); a bare edge stays as it was.
  return { blocks, cards: cardBoxes, rules, letter: L, charW, lineGap, text: { w, h, d: textInk }, page: { w, h, d: pageInk }, ...(cut ? { cut: { w, h, d: cut } } : {}) };
}

/** WHITE padding round every crop (Sebin 12-16: 12 px). */
export const CROP_PAD = 12;
/** A crop of the page's text ink, as a grey image (ink black on white), with CROP_PAD of white round it. The box must
 *  lie in the image it was measured on (same size and scale): anything else is a bug, so it throws. */
export function cropText(t: Bin, b: Box, margin = 2): Gray {
  if (b.x0 < 0 || b.y0 < 0 || b.x1 > t.w || b.y1 > t.h || b.x1 <= b.x0 || b.y1 <= b.y0) throw new Error(`crop box outside the page it was measured on (${b.x0},${b.y0},${b.x1},${b.y1} in ${t.w}×${t.h})`);
  const x0 = Math.max(0, Math.floor(b.x0) - margin), y0 = Math.max(0, Math.floor(b.y0) - margin), x1 = Math.min(t.w, Math.ceil(b.x1) + margin), y1 = Math.min(t.h, Math.ceil(b.y1) + margin);
  const cw = x1 - x0, ch = y1 - y0, W = cw + 2 * CROP_PAD, H = ch + 2 * CROP_PAD, d = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (t.d[(y0 + y) * t.w + x0 + x]) d[(y + CROP_PAD) * W + x + CROP_PAD] = 0;
  return { w: W, h: H, d };
}
/** Where the crop of box `b` starts on the page (its top-left pixel is page pixel (x, y) minus the padding). */
export function cropOrigin(t: Bin, b: Box, margin = 2): [number, number] {
  return [Math.max(0, Math.floor(b.x0) - margin) - CROP_PAD, Math.max(0, Math.floor(b.y0) - margin) - CROP_PAD];
}

/** Pictures by their grey: cells half a letter wide where most pixels are mid grey (a photo's tones; text is black on
 *  white with only its edges grey), joined into areas at least two and a half letters each way. */
export function greyAreas(g: Gray, L: number): Box[] {
  const c = Math.max(4, Math.round(L / 2)), cw = Math.ceil(g.w / c), ch = Math.ceil(g.h / c), on = new Uint8Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let mid = 0, n = 0;
    for (let y = cy * c; y < Math.min(g.h, (cy + 1) * c); y++) for (let x = cx * c; x < Math.min(g.w, (cx + 1) * c); x++) { const v = g.d[y * g.w + x]!; n++; if (v >= 60 && v <= 195) mid++; }
    on[cy * cw + cx] = mid >= 0.5 * n ? 1 : 0;
  }
  const out: Box[] = [];
  for (const b of components({ w: cw, h: ch, d: on })) {
    const bx = { x0: b.x0 * c, y0: b.y0 * c, x1: Math.min(g.w, (b.x1 + 1) * c), y1: Math.min(g.h, (b.y1 + 1) * c) };
    if (bx.x1 - bx.x0 >= 2.5 * L && bx.y1 - bx.y0 >= 2.5 * L && b.n >= 0.4 * (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1)) out.push(bx);
  }
  return out;
}
