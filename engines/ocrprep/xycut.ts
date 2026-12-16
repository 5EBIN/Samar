// Reading order by recursive XY-cut (Nagy and Seth, 1984; round 13 part C, Sebin 12-16). The page's boxes (Tesseract's
// blocks, or our own text blocks) are projected onto each axis; the region is cut at its widest white gap and each part
// is cut again, until no gap is left. A cut across the page (a gap in the vertical projection) reads top part first; a
// cut down the page (a gap in the horizontal projection) reads the left part first, the right part first in Arabic.
// The order is the tree's: left to right, top to bottom. The classic method is free to use (published 1984).
//
// Ruled lines (a form's boxes, a card's border, a dashed cut line) can be passed as separators: a rule that spans most
// of a region is a cut there before any white gap.

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Rule = Box & { dir: 'h' | 'v' };
export type CutOptions = {
  /** Read right to left (Arabic): a cut down the page reads its right part first. */
  rtl?: boolean;
  /** Smallest white gap that counts, across the page (between rows) and down the page (between columns). */
  minGapY?: number;
  minGapX?: number;
  /** Rules (ruled lines) that cut a region when they span at least `ruleSpan` of it (default 0.8). */
  rules?: Rule[];
  ruleSpan?: number;
  /** Which gap cuts first: the widest of either kind (classic), or any gap down the page before one across it ('x',
   *  columns first), or across before down ('y', rows first). */
  prefer?: 'widest' | 'x' | 'y';
};

/** The white gaps between intervals, as [from, to], with intervals that touch or overlap merged. */
export function gaps(spans: [number, number][]): [number, number][] {
  const s = [...spans].sort((a, b) => a[0] - b[0]), out: [number, number][] = [];
  let end = -Infinity;
  for (const [a, b] of s) {
    if (end > -Infinity && a > end) out.push([end, a]);
    end = Math.max(end, b);
  }
  return out;
}

const bound = (bs: Box[]): Box => ({ x0: Math.min(...bs.map(b => b.x0)), y0: Math.min(...bs.map(b => b.y0)), x1: Math.max(...bs.map(b => b.x1)), y1: Math.max(...bs.map(b => b.y1)) });

/** The order to read the boxes in, as indices into `boxes`. */
export function xyCutOrder(boxes: Box[], o: CutOptions = {}): number[] { return xyCutLeaves(boxes, o).flat(); }

/** The regions no gap or rule cuts any more (the leaves of the tree), in reading order, each its boxes in order. */
export function xyCutLeaves(boxes: Box[], o: CutOptions = {}): number[][] {
  const minX = o.minGapX ?? 1, minY = o.minGapY ?? 1, span = o.ruleSpan ?? 0.8, rules = o.rules ?? [], prefer = o.prefer ?? 'widest';
  const leaves: number[][] = [];
  const centre = (b: Box, axis: 'x' | 'y') => axis === 'x' ? (b.x0 + b.x1) / 2 : (b.y0 + b.y1) / 2;
  const leaf = (ids: number[]) => {
    const out: number[] = [];
    // No gap left: top to bottom, then along the line (boxes that share a row by more than half their height).
    const s = [...ids].sort((a, b) => boxes[a]!.y0 - boxes[b]!.y0);
    const rows: number[][] = [];
    for (const i of s) {
      const b = boxes[i]!, r = rows[rows.length - 1];
      const last = r ? bound(r.map(k => boxes[k]!)) : null;
      if (r && last && Math.min(b.y1, last.y1) - Math.max(b.y0, last.y0) > 0.5 * Math.min(b.y1 - b.y0, last.y1 - last.y0)) r.push(i); else rows.push([i]);
    }
    for (const r of rows) out.push(...r.sort((a, b) => o.rtl ? boxes[b]!.x1 - boxes[a]!.x1 : boxes[a]!.x0 - boxes[b]!.x0));
    leaves.push(out);
  };
  const cut = (ids: number[]) => {
    if (ids.length <= 1) { if (ids.length) leaves.push([...ids]); return; }
    const R = bound(ids.map(i => boxes[i]!));
    // A rule that spans most of this region cuts it before any white gap; a rule across it before one down it.
    let best: { axis: 'x' | 'y'; at: number; w: number } | null = null;
    for (const r of rules) {
      if (r.dir === 'h' && r.y0 > R.y0 && r.y1 < R.y1 && Math.min(r.x1, R.x1) - Math.max(r.x0, R.x0) >= span * (R.x1 - R.x0)) {
        const at = (r.y0 + r.y1) / 2, above = ids.some(i => centre(boxes[i]!, 'y') < at), below = ids.some(i => centre(boxes[i]!, 'y') > at);
        if (above && below && (!best || best.axis === 'x')) best = { axis: 'y', at, w: Infinity };
      }
      if (r.dir === 'v' && r.x0 > R.x0 && r.x1 < R.x1 && Math.min(r.y1, R.y1) - Math.max(r.y0, R.y0) >= span * (R.y1 - R.y0)) {
        const at = (r.x0 + r.x1) / 2, left = ids.some(i => centre(boxes[i]!, 'x') < at), right = ids.some(i => centre(boxes[i]!, 'x') > at);
        if (left && right && !best) best = { axis: 'x', at, w: Infinity };
      }
    }
    if (!best) {
      const gy = gaps(ids.map(i => [boxes[i]!.y0, boxes[i]!.y1])).filter(([a, b]) => b - a >= minY);
      const gx = gaps(ids.map(i => [boxes[i]!.x0, boxes[i]!.x1])).filter(([a, b]) => b - a >= minX);
      // Classic: the widest gap; a cut down the page must be wider than the widest across it (ties read top first).
      // Preferred axis: the widest gap of that kind when there is one, else the widest of the other kind.
      const widest = (gs: [number, number][], axis: 'x' | 'y') => gs.reduce<typeof best>((m, [a, b]) => (!m || b - a > m.w ? { axis, at: (a + b) / 2, w: b - a } : m), null);
      const by = widest(gy, 'y'), bx = widest(gx, 'x');
      best = prefer === 'x' ? bx ?? by : prefer === 'y' ? by ?? bx : (bx && (!by || bx.w > by.w) ? bx : by);
    }
    if (!best) { leaf(ids); return; }
    const { axis, at } = best;
    const first = ids.filter(i => centre(boxes[i]!, axis) < at), second = ids.filter(i => centre(boxes[i]!, axis) >= at);
    if (!first.length || !second.length) { leaf(ids); return; }
    const parts = axis === 'x' && o.rtl ? [second, first] : [first, second];
    for (const p of parts) cut(p);
  };
  cut(boxes.map((_, i) => i));
  return leaves;
}
