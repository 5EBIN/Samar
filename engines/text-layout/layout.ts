// Deterministic text layout for the slide maker (docs/slide-maker.md §7). Everything works from the font metrics in
// metrics.json (built from the self-hosted fonts by scripts/font-metrics.mjs), never from rendering, so one outline
// gives the same lines in every browser and in every export. Shared: the landing page generator and the Website maker
// can use it for balanced headlines later.
import METRICS from './metrics.json';

type FaceMetrics = { ascent: number; descent: number; avg: number; adv: Record<string, number>; kern: Record<string, number> };
const FACES = METRICS.faces as Record<string, FaceMetrics>;
export const METRICS_VERSION = METRICS.version;
export type FaceId = keyof typeof METRICS.faces;
export const FACE_IDS = Object.keys(FACES) as FaceId[];

function faceOf(face: FaceId): FaceMetrics {
  const f = FACES[face];
  if (!f) throw new Error(`text-layout: unknown face ${face}`);
  return f;
}

/** Width of a run of text in px at a font size, with the font's own kerning. A character the metrics lack counts as
 *  the face's average width. `track` is letter spacing in em, added after every character as browsers do. */
export function textWidth(text: string, face: FaceId, size: number, track = 0): number {
  const f = faceOf(face);
  let u = 0, prev = '';
  for (const c of text) {
    u += (f.adv[c] ?? f.avg) + track * 1000;
    if (prev) u += f.kern[prev + c] ?? 0;
    prev = c;
  }
  return (u * size) / 1000;
}

export type Line = { text: string; width: number };
type Word = { text: string; w: number };

/** Words of a paragraph, with a word wider than the box broken into pieces that fit (no hyphen). */
function words(text: string, face: FaceId, size: number, maxWidth: number, track = 0): Word[] {
  const out: Word[] = [];
  for (const t of text.split(/\s+/).filter(Boolean)) {
    const w = textWidth(t, face, size, track);
    if (w <= maxWidth) { out.push({ text: t, w }); continue; }
    let piece = '';
    for (const c of t) {
      if (piece && textWidth(piece + c, face, size, track) > maxWidth) { out.push({ text: piece, w: textWidth(piece, face, size, track) }); piece = ''; }
      piece += c;
    }
    if (piece) out.push({ text: piece, w: textWidth(piece, face, size, track) });
  }
  return out;
}

/** Penalty (in squared px of shortfall) for a paragraph whose last line holds one word. */
const WIDOW = (maxWidth: number) => (maxWidth * 0.5) ** 2;

/**
 * Knuth–Plass total-fit line breaking, ragged right: chooses the breaks that minimise the sum of squared shortfalls
 * of every line but the last, plus a penalty for a last line of one word. No justification, no hyphens.
 */
export function breakLines(text: string, face: FaceId, size: number, maxWidth: number, track = 0): Line[] {
  const ws = words(text, face, size, maxWidth, track);
  if (!ws.length) return [];
  const sp = textWidth(' ', face, size, track), n = ws.length;
  const cost = new Array<number>(n + 1).fill(Infinity), from = new Array<number>(n + 1).fill(0);
  cost[0] = 0;
  for (let j = 1; j <= n; j++) {
    let len = -sp;
    for (let i = j - 1; i >= 0; i--) {
      len += ws[i]!.w + sp;
      if (len > maxWidth + 1e-6 && i < j - 1) break;
      const last = j === n;
      const c = cost[i]! + (last ? (j - i === 1 && n > 1 ? WIDOW(maxWidth) : 0) : (maxWidth - len) ** 2);
      if (c < cost[j]!) { cost[j] = c; from[j] = i; }
    }
  }
  const lines: Line[] = [];
  for (let j = n; j > 0; j = from[j]!) {
    const part = ws.slice(from[j]!, j);
    lines.unshift({ text: part.map(w => w.text).join(' '), width: part.reduce((t, w) => t + w.w, 0) + sp * (part.length - 1) });
  }
  return lines;
}

/**
 * A balanced title: the same number of lines as the best ragged breaking, at the narrowest width that keeps that
 * number, so the lines come out close in length and the last line is not one short word.
 */
export function balanceTitle(text: string, face: FaceId, size: number, maxWidth: number, track = 0): Line[] {
  const base = breakLines(text, face, size, maxWidth, track);
  if (base.length < 2) return base;
  let lo = Math.max(...words(text, face, size, maxWidth, track).map(w => w.w)), hi = maxWidth, best = base;
  for (let k = 0; k < 24 && hi - lo > 0.5; k++) {
    const mid = (lo + hi) / 2, lines = breakLines(text, face, size, mid, track);
    if (lines.length <= base.length) { best = lines; hi = mid; } else lo = mid;
  }
  return best;
}

export type Box = { width: number; height: number };
export type Role = { face: FaceId; scale: readonly number[]; minSize: number; lineHeight: number; paragraphGap?: number; balance?: boolean; /** letter spacing, em */ track?: number };
export type Fit = { size: number; lines: Line[][]; height: number; fits: boolean };

/** Lay out paragraphs at one size. */
export function setParagraphs(paras: readonly string[], role: Role, size: number, width: number): Fit {
  const lines = paras.map(p => (role.balance ? balanceTitle : breakLines)(p, role.face, size, width, role.track ?? 0));
  const lh = size * role.lineHeight, gap = size * (role.paragraphGap ?? 0);
  const height = lines.reduce((t, l) => t + l.length * lh, 0) + gap * Math.max(0, paras.length - 1);
  return { size, lines, height, fits: false };
}

/** The sizes a role may use, largest first, down to its minimum. */
export const sizesOf = (role: Role) => [...new Set(role.scale)].filter(s => s >= role.minSize).sort((a, b) => b - a);

/**
 * Fit to box: the largest size on the role's scale (not below its minimum) whose layout fits the box's height and
 * width. Binary search over the discrete steps (fitting is monotonic in size). When none fits, the minimum size is
 * returned with fits: false, and the caller splits the content (section 6, rule 3); the layout itself never changes.
 */
export function fitToBox(paras: readonly string[], role: Role, box: Box): Fit {
  const sizes = sizesOf(role);
  if (!sizes.length) throw new Error('text-layout: role has no size at or above its minimum');
  const ok = (f: Fit) => f.height <= box.height + 1e-6 && f.lines.every(p => p.every(l => l.width <= box.width + 1e-6));
  let lo = 0, hi = sizes.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ok(setParagraphs(paras, role, sizes[mid]!, box.width))) { found = mid; hi = mid - 1; } else lo = mid + 1;
  }
  const f = setParagraphs(paras, role, sizes[found < 0 ? sizes.length - 1 : found]!, box.width);
  return { ...f, fits: found >= 0 };
}

export type SplitOptions = { gap?: number; listPenalty?: number; isList?: boolean };

/**
 * Splitting over slides by dynamic programming: choose cut points in a sequence of block heights so every part fits
 * the box, minimising the sum over parts of (unused height)², plus a penalty for a part of a list that holds one item.
 * A block taller than the box gets a part of its own. Returns the parts as [start, end) index pairs. O(n²).
 */
export function splitBlocks(heights: readonly number[], boxHeight: number, o: SplitOptions = {}): [number, number][] {
  const n = heights.length, gap = o.gap ?? 0, pen = o.isList ? (o.listPenalty ?? boxHeight ** 2) : 0;
  if (!n) return [];
  const cost = new Array<number>(n + 1).fill(Infinity), from = new Array<number>(n + 1).fill(0);
  cost[0] = 0;
  for (let j = 1; j <= n; j++) {
    let h = -gap;
    for (let i = j - 1; i >= 0; i--) {
      h += heights[i]! + gap;
      if (h > boxHeight + 1e-6 && i < j - 1) break;
      const c = cost[i]! + Math.max(0, boxHeight - h) ** 2 + (j - i === 1 && n > 1 ? pen : 0);
      if (c < cost[j]!) { cost[j] = c; from[j] = i; }
    }
  }
  const parts: [number, number][] = [];
  for (let j = n; j > 0; j = from[j]!) parts.unshift([from[j]!, j]);
  return parts;
}

export type Placed = { parts: { paras: string[]; fit: Fit }[] };

/**
 * The whole rule 3 of the design-around: fit the paragraphs into the box by making the font smaller, down to the
 * role's minimum; if they still don't fit, split them over more parts at paragraph boundaries (heights measured at
 * the minimum size) and fit each part again. The caller keeps the same layout for every part.
 */
export function place(paras: readonly string[], role: Role, box: Box, opts: { isList?: boolean } = {}): Placed {
  const whole = fitToBox(paras, role, box);
  if (whole.fits || paras.length < 2) return { parts: [{ paras: [...paras], fit: whole }] };
  const min = Math.min(...sizesOf(role));
  const heights = paras.map(p => setParagraphs([p], role, min, box.width).height);
  const parts = splitBlocks(heights, box.height, { gap: min * (role.paragraphGap ?? 0), isList: opts.isList });
  return { parts: parts.map(([a, b]) => { const ps = paras.slice(a, b); return { paras: ps, fit: fitToBox(ps, role, box) }; }) };
}

/** Line box metrics for a face at a size: ascent and descent in px (for placing baselines in PDF and .pptx). */
export function lineMetrics(face: FaceId, size: number) {
  const f = faceOf(face);
  return { ascent: (f.ascent * size) / 1000, descent: (-f.descent * size) / 1000 };
}
