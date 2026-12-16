// Maximal empty rectangles among obstacles (Breuel, "Two geometric algorithms for layout analysis", 2002), our own
// code. Used when a block's column gap is not one straight white band from top to bottom (a line that runs into the
// gutter blocks the projection), so XY-cut can't split it: the tallest white rectangle between the obstacles (the
// letters' boxes) that has text on both sides is the gutter. Branch and bound on a priority queue: take the best
// rectangle so far; if no obstacle lies inside it, it is the answer; else split it round one obstacle (left, right,
// above, below) and queue the parts. The quality (here the height, for a gutter) of a part is never more than its
// whole, so the first empty rectangle taken is the best one. Free to use (a published algorithm).
import type { Box } from './xycut';

export type WhiteOptions = { minWidth: number; minHeight: number; /** Give up after this many steps. */ maxSteps?: number };

const overlaps = (r: Box, b: Box) => b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0;

/** Empty rectangles inside `page`, tallest first, as many as `accept` asks for: return true from `accept` to stop. */
export function whiteRects(page: Box, obstacles: Box[], o: WhiteOptions, accept: (r: Box) => boolean): Box | null {
  type Item = { r: Box; obs: Box[]; q: number };
  const q = (r: Box) => r.y1 - r.y0;
  const heap: Item[] = [];
  const push = (it: Item) => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p]!.q >= heap[i]!.q) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; } };
  const pop = (): Item | undefined => {
    const top = heap[0], last = heap.pop();
    if (heap.length && last) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l]!.q > heap[m]!.q) m = l; if (r < heap.length && heap[r]!.q > heap[m]!.q) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i]!, heap[m]!]; i = m; } }
    return top;
  };
  const ok = (r: Box) => r.x1 - r.x0 >= o.minWidth && r.y1 - r.y0 >= o.minHeight;
  push({ r: page, obs: obstacles.filter(b => overlaps(page, b)), q: q(page) });
  for (let step = 0, max = o.maxSteps ?? 20_000; step < max; step++) {
    const it = pop();
    if (!it) return null;
    if (!it.obs.length) { if (accept(it.r)) return it.r; continue; }
    // Pivot: the obstacle nearest the rectangle's centre (Breuel's choice keeps the tree shallow).
    const cx = (it.r.x0 + it.r.x1) / 2, cy = (it.r.y0 + it.r.y1) / 2;
    let p = it.obs[0]!, d = Infinity;
    for (const b of it.obs) { const e = Math.abs((b.x0 + b.x1) / 2 - cx) + Math.abs((b.y0 + b.y1) / 2 - cy); if (e < d) { d = e; p = b; } }
    const r = it.r;
    for (const s of [{ ...r, x1: p.x0 }, { ...r, x0: p.x1 }, { ...r, y1: p.y0 }, { ...r, y0: p.y1 }]) {
      if (!ok(s)) continue;
      push({ r: s, obs: it.obs.filter(b => overlaps(s, b)), q: q(s) });
    }
  }
  return null;
}

/** A column gap inside a block: the tallest white rectangle at least `minWidth` wide and `minHeight` tall, with
 * obstacles (letters) close beside it on both sides, over most of its height, and not at the block's edge. */
export function gutter(obstacles: Box[], minWidth: number, minHeight: number, letter: number): Box | null {
  if (obstacles.length < 6) return null;
  const page: Box = { x0: Math.min(...obstacles.map(b => b.x0)), y0: Math.min(...obstacles.map(b => b.y0)), x1: Math.max(...obstacles.map(b => b.x1)), y1: Math.max(...obstacles.map(b => b.y1)) };
  return whiteRects(page, obstacles, { minWidth, minHeight }, r => {
    if (r.x0 <= page.x0 + letter || r.x1 >= page.x1 - letter) return false;
    const beside = (side: 'l' | 'r') => {
      const near = obstacles.filter(b => b.y0 < r.y1 && b.y1 > r.y0 && (side === 'l' ? b.x1 <= r.x0 && r.x0 - b.x1 <= 2 * letter : b.x0 >= r.x1 && b.x0 - r.x1 <= 2 * letter));
      // Text along most of the gap's height on this side (counted in rows a letter tall).
      const rows = new Set(near.flatMap(b => { const a = Math.floor(Math.max(b.y0, r.y0) / letter), z = Math.floor((Math.min(b.y1, r.y1) - 1) / letter); return Array.from({ length: Math.max(0, z - a + 1) }, (_, k) => a + k); }));
      return rows.size >= 0.4 * (r.y1 - r.y0) / letter;
    };
    return beside('l') && beside('r');
  });
}
