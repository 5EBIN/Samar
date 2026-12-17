// QR codes by their finder patterns (Sebin 12-16, OCR item 1). A QR code has three "finder" squares in its corners:
// a dark ring, a light ring and a solid dark centre, which read 1:1:3:1:1 dark-light-dark-light-dark across their
// middle in any direction. Three of them the same size at the corners of a right angle mark a code, however its modules
// broke into pieces when the page was thresholded (on small cards they come out letter-sized and were read as text).
// Works from about 40×40 px (the plan takes codes from 34 px, "~40"; a version-1 code there has modules of 1.6 px).

import type { Gray } from './prep';
import type { Box } from './xycut';

type Hit = { x: number; y: number; s: number };

/** Runs of dark/light along a line of `n` pixels; `dark(i)` says whether pixel i is dark. */
function runs(n: number, dark: (i: number) => boolean): { at: number; len: number; dark: boolean }[] {
  const out: { at: number; len: number; dark: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const v = dark(i), last = out[out.length - 1];
    if (last && last.dark === v) last.len++; else out.push({ at: i, len: 1, dark: v });
  }
  return out;
}

/** Five runs in 1:1:3:1:1 (each module run within half a module of its share, a module at least 0.8 px). */
function ratio(r: { len: number }[]): number {
  const tot = r.reduce((s, x) => s + x.len, 0), m = tot / 7;
  if (m < 0.8) return 0;
  const want = [1, 1, 3, 1, 1];
  for (let k = 0; k < 5; k++) if (Math.abs(r[k]!.len - want[k]! * m) > (k === 2 ? 1.2 : 0.75) * m + 0.5) return 0;
  return tot;
}

/** Centres of finder patterns: 1:1:3:1:1 across a row, checked down the column through its centre. */
export function finderHits(g: Gray, thr = 128): Hit[] {
  const { w, h, d } = g, hits: Hit[] = [];
  const dk = (x: number, y: number) => d[y * w + x]! < thr;
  for (let y = 0; y < h; y++) {
    const rs = runs(w, x => dk(x, y));
    for (let k = 0; k + 5 <= rs.length; k++) {
      if (!rs[k]!.dark) continue;
      const five = rs.slice(k, k + 5), tot = ratio(five);
      if (!tot) continue;
      const cx = Math.round(five[2]!.at + five[2]!.len / 2 - 0.5);
      // Down the column: the run of dark through (cx, y), then two runs each way.
      const col = runs(h, yy => dk(cx, yy));
      const c = col.findIndex(r => r.at <= y && y < r.at + r.len);
      if (c < 2 || c + 2 >= col.length || !col[c]!.dark) continue;
      const vt = ratio(col.slice(c - 2, c + 3));
      if (!vt || vt < 0.6 * tot || vt > 1.6 * tot) continue;
      hits.push({ x: cx, y: col[c]!.at + col[c]!.len / 2 - 0.5, s: (tot + vt) / 2 });
    }
  }
  // One hit per pattern: hits within a third of a pattern's size of each other are one.
  const out: (Hit & { n: number })[] = [];
  for (const p of hits) {
    const q = out.find(o => Math.hypot(o.x / o.n - p.x, o.y / o.n - p.y) < Math.max(2, (o.s / o.n) / 3));
    if (q) { q.x += p.x; q.y += p.y; q.s += p.s; q.n++; } else out.push({ ...p, n: 1 });
  }
  // A real finder is hit on several rows (its centre is 3 modules tall); a single row is a chance match in text.
  return out.filter(o => o.n >= 2).map(o => ({ x: o.x / o.n, y: o.y / o.n, s: o.s / o.n }));
}

/** Largest leg (finder centre to finder centre) in finder sizes: 170 modules over 7 for a version-40 code, rounded up. */
export const MAX_LEG = 25;
/** Least share of dark pixels in a code's box (QR codes run near half; body text on a page about a tenth to a fifth). */
export const MIN_DARK = 0.28;
function darkShare(g: Gray, b: Box, thr: number): number {
  let dark = 0, n = 0;
  const step = Math.max(1, Math.floor(Math.min(b.x1 - b.x0, b.y1 - b.y0) / 200));
  for (let y = b.y0; y < b.y1; y += step) for (let x = b.x0; x < b.x1; x += step) { n++; if (g.d[y * g.w + x]! < thr) dark++; }
  return n ? dark / n : 0;
}

/** Codes: three finders of about the same size at the corners of a right angle (two sides equal, the third √2 of them,
 *  the legs at least 1.7 patterns: a code has 21 modules or more, so its finders' centres are 14 or more modules apart
 *  and a finder is 7). Returns each code's box (the finders' outer edges), at least `minSide` a side. */
export function findQRs(g: Gray, minSide = 40, thr = 128): Box[] {
  const f = finderHits(g, thr), out: Box[] = [], used = new Set<number>();
  for (let a = 0; a < f.length; a++) for (let b = a + 1; b < f.length; b++) for (let c = b + 1; c < f.length; c++) {
    if (used.has(a) || used.has(b) || used.has(c)) continue;
    const t = [f[a]!, f[b]!, f[c]!], s = t.map(p => p.s), smax = Math.max(...s), smin = Math.min(...s);
    if (smax > 1.5 * smin) continue;
    // The corner is the finder opposite the longest side.
    const dd = (p: Hit, q: Hit) => Math.hypot(p.x - q.x, p.y - q.y);
    const sides = [dd(t[1]!, t[2]!), dd(t[0]!, t[2]!), dd(t[0]!, t[1]!)];
    const k = sides.indexOf(Math.max(...sides)), legs = sides.filter((_, i) => i !== k);
    const leg = (legs[0]! + legs[1]!) / 2, sm = (smax + smin) / 2;
    if (Math.abs(legs[0]! - legs[1]!) > 0.2 * leg || Math.abs(sides[k]! - Math.SQRT2 * leg) > 0.2 * leg || leg < 1.7 * sm) continue;
    // At most a version-40 code: 177 modules, finders' centres 170 modules apart, a finder 7 (Sebin 12-17: three bold
    // letters far apart on a scanned page made a "code" across the body text, and the text in it went unread).
    if (leg > MAX_LEG * sm) continue;
    const half = sm / 2;
    const box = { x0: Math.min(...t.map(p => p.x)) - half, y0: Math.min(...t.map(p => p.y)) - half, x1: Math.max(...t.map(p => p.x)) + half + 1, y1: Math.max(...t.map(p => p.y)) + half + 1 };
    // The fourth corner: a code is square, so the box from three corners (axis-aligned codes) is the code. A turned code
    // gives a box larger than its legs; take the square through the three corners and the fourth one they imply.
    const cn = t[k]!, o = t.filter((_, i) => i !== k), fourth = { x: o[0]!.x + o[1]!.x - cn.x, y: o[0]!.y + o[1]!.y - cn.y };
    const all = [...t, fourth];
    const bb = { x0: Math.floor(Math.min(box.x0, ...all.map(p => p.x - half))), y0: Math.floor(Math.min(box.y0, ...all.map(p => p.y - half))), x1: Math.ceil(Math.max(box.x1, ...all.map(p => p.x + half + 1))), y1: Math.ceil(Math.max(box.y1, ...all.map(p => p.y + half + 1))) };
    const cl = { x0: Math.max(0, bb.x0), y0: Math.max(0, bb.y0), x1: Math.min(g.w, bb.x1), y1: Math.min(g.h, bb.y1) };
    if (Math.min(cl.x1 - cl.x0, cl.y1 - cl.y0) < minSide) continue;
    // A code is about half dark modules; a stretch of text is far lighter.
    if (darkShare(g, cl, thr) < MIN_DARK) continue;
    out.push(cl);
    used.add(a); used.add(b); used.add(c);
  }
  return out;
}
