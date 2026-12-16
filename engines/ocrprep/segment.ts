// Page segmentation into text blocks in reading order (round 13 part C2, Sebin 12-16). Our own code, no model:
//  1. Ruled lines (a card's border, a form's boxes, a dashed cut line) by morphological opening (prep.ts `rules`),
//     kept when thin and clear of text; they are taken out of the ink and used as cut positions.
//  2. Pictures and codes are dropped: any piece of ink taller and wider than 2.5 letters (a letter, or a joined word,
//     is never both), with every smaller piece touching its box; any block taller and wider than two letters whose ink
//     covers more than two fifths of its box (text covers well under a third); blocks of only line-like pieces (edges);
//     and the leftovers of rounded corners at the ends of rules.
//  3. Blocks: recursive XY-cut over the remaining pieces (tools/ocr/xycut), rules first, white gaps of at least 1.5
//     letters between columns or 1.2 letters between paragraphs; a block whose column gap is not one straight
//     band falls back to Breuel's whitespace rectangles (tools/ocr/whitespace).
//  4. Reading order, after XY-Cut++ (Liu et al., arXiv 2504.10258, 2025; written from the paper, which released no
//     code and uses a trained layout detector we don't have): blocks wider than 1.3 times the median block width that
//     lie over two or more other blocks (projected on the x axis), and headings (one line, letters a quarter taller
//     than the page's), are masked; masked blocks with no block beside them split the page into bands; inside a band
//     the rest is cut columns first, or rows first when masked blocks cover more than 0.9 of the unmasked blocks' area
//     (the paper's density rule); each masked block goes back in before the first ordered block below it that it lies
//     over (the paper's vertical-continuity and overlap terms; no label priority, we have no labels).
import { components, rules as findRules, sauvola, touching, type Box as PBox, type Gray, type PrepInfo, type Table } from './prep';
import { xyCutLeaves, xyCutOrder, type Box, type Rule } from './xycut';
import { gutter } from './whitespace';

export type Block = Box & { /** Pieces of ink in it. */ n: number; /** One line of larger letters. */ heading: boolean };
export type Segmentation = { blocks: Block[]; rules: Rule[]; dropped: Box[]; letter: number };

const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0);
const union = (bs: Box[]): Box => ({ x0: Math.min(...bs.map(b => b.x0)), y0: Math.min(...bs.map(b => b.y0)), x1: Math.max(...bs.map(b => b.x1)), y1: Math.max(...bs.map(b => b.y1)) });
const xOver = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
const yOver = (a: Box, b: Box) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);

/** Rules of a ruled table that the clean-up found (and took out of the image), as cut positions. */
export function tableRules(t: Table | null): Rule[] {
  if (!t) return [];
  const [x, y, w, h] = t.box;
  return [...t.rows.map(r => ({ dir: 'h' as const, x0: x, x1: x + w, y0: r, y1: r + 1 })), ...t.cols.map(c => ({ dir: 'v' as const, x0: c, x1: c + 1, y0: y, y1: y + h }))];
}

/** Blocks of text in reading order. `letter`: letter height in this image (from the clean-up). */
export function segment(g: Gray, letter: number, extraRules: Rule[] = []): Segmentation {
  const L = Math.max(6, letter), { w, h } = g;
  const bin = sauvola(g, Math.max(15, Math.round(L * 2) | 1));
  // 1. Ruled lines: runs of ink at least six letters long (or a twelfth of the page), gaps of a third of a letter
  //    bridged (dashed lines; a text line bridged this way is too thick to count), thin and clear of text.
  const tr = findRules(bin, Math.max(L * 6, Math.round(Math.min(w, h) / 12)), Math.max(2, Math.round(L * 0.7)));
  const thin = Math.max(4, Math.round(L / 4));
  // Devanagari's headline (shirorekha) is a long thin line too, but letters hang from it: many separate strokes leave it
  // within two pixels, about one per letter. A ruled line meets only the few lines that cross it.
  const hanging = (q: { at: number; from: number; to: number; top?: number }) => {
    let runs = 0, inRun = false;
    for (let x = q.from; x <= q.to; x++) {
      const y = q.at + 2, ink = y < h ? bin.d[y * w + x]! : 0;
      if (ink && !inRun) runs++;
      inRun = !!ink;
    }
    return runs / Math.max(1, (q.to - q.from + 1) / L) >= 0.3;
  };
  const keep = (q: { at: number; from: number; to: number; thick?: number; top?: number }, hor: boolean) => (q.thick ?? 1) <= thin && touching(bin, q, hor) < 0.25 && !(hor && hanging(q));
  const rules: Rule[] = [...extraRules];
  const d = bin.d.slice();
  for (const q of tr.hor.filter(q => keep(q, true))) {
    rules.push({ dir: 'h', x0: q.from, x1: q.to + 1, y0: q.top ?? q.at, y1: q.at + 1 });
    for (let y = Math.max(0, (q.top ?? q.at) - 1); y <= Math.min(h - 1, q.at + 1); y++) d.fill(0, y * w + q.from, y * w + q.to + 1);
  }
  // A line down the page must be mostly solid: stacked letter stems in aligned text (a monospaced table) are bridged
  // across the line gaps like a dashed line, but leave more than a fifth of the run white.
  const solid = (q: { at: number; from: number; to: number; top?: number }) => {
    let ink = 0;
    for (let y = q.from; y <= q.to; y++) { let any = 0; for (let x = q.top ?? q.at; x <= q.at; x++) any |= bin.d[y * w + x]!; ink += any; }
    return ink >= 0.8 * (q.to - q.from + 1);
  };
  for (const q of tr.ver.filter(q => keep(q, false) && solid(q))) {
    rules.push({ dir: 'v', x0: q.top ?? q.at, x1: q.at + 1, y0: q.from, y1: q.to + 1 });
    for (let x = Math.max(0, (q.top ?? q.at) - 1); x <= Math.min(w - 1, q.at + 1); x++) for (let y = q.from; y <= q.to; y++) d[y * w + x] = 0;
  }
  // 2. Pieces of ink; specks out; pictures and codes out.
  const pieces = components({ w, h, d }).filter(b => b.n >= Math.max(3, (L * L) / 120));
  const large = pieces.filter(b => b.y1 - b.y0 + 1 > 2.5 * L && b.x1 - b.x0 + 1 > 2.5 * L);
  // A large piece with no more ink than a thin outline of its box is a frame (a box whose border the rule search
  // missed, as on a blurred small image): its four sides become rules, and what is inside it stays.
  const frame = (b: PBox) => b.n <= 2 * (b.x1 - b.x0 + b.y1 - b.y0 + 2) * thin && b.x1 - b.x0 + 1 > 6 * L && b.y1 - b.y0 + 1 > 6 * L;
  for (const b of large.filter(frame)) rules.push(
    { dir: 'h', x0: b.x0, x1: b.x1 + 1, y0: b.y0, y1: b.y0 + 1 }, { dir: 'h', x0: b.x0, x1: b.x1 + 1, y0: b.y1, y1: b.y1 + 1 },
    { dir: 'v', x0: b.x0, x1: b.x0 + 1, y0: b.y0, y1: b.y1 + 1 }, { dir: 'v', x0: b.x1, x1: b.x1 + 1, y0: b.y0, y1: b.y1 + 1 });
  const big = large.filter(b => !frame(b));
  const dropped: Box[] = big.map(b => ({ x0: b.x0, y0: b.y0, x1: b.x1 + 1, y1: b.y1 + 1 }));
  // Pieces touching a dropped box (within a third of a letter) go with it; repeat until nothing changes, so the
  // scattered squares of a code or the shapes of a picture all go. Text stays clear of a picture by more than that.
  let text: PBox[] = pieces.filter(b => !large.includes(b));
  for (let changed = true; changed;) {
    changed = false;
    const m = L / 3;
    for (const db of dropped) {
      const ins = text.filter(b => b.x0 < db.x1 + m && b.x1 + 1 > db.x0 - m && b.y0 < db.y1 + m && b.y1 + 1 > db.y0 - m);
      if (!ins.length) continue;
      text = text.filter(b => !ins.includes(b));
      for (const b of ins) { db.x0 = Math.min(db.x0, b.x0); db.y0 = Math.min(db.y0, b.y0); db.x1 = Math.max(db.x1, b.x1 + 1); db.y1 = Math.max(db.y1, b.y1 + 1); }
      changed = true;
    }
  }
  // A rounded corner is left where two rules end: pieces within 0.6 letters of a rule's end, no bigger than a letter.
  const ends = rules.flatMap(r => r.dir === 'h' ? [[r.x0, (r.y0 + r.y1) / 2], [r.x1, (r.y0 + r.y1) / 2]] : [[(r.x0 + r.x1) / 2, r.y0], [(r.x0 + r.x1) / 2, r.y1]]);
  text = text.filter(b => !(b.x1 - b.x0 <= 1.2 * L && b.y1 - b.y0 <= 1.2 * L && ends.some(([x, y]) => x! >= b.x0 - 0.6 * L && x! <= b.x1 + 0.6 * L && y! >= b.y0 - 0.6 * L && y! <= b.y1 + 0.6 * L)));
  const boxes: Box[] = text.map(b => ({ x0: b.x0, y0: b.y0, x1: b.x1 + 1, y1: b.y1 + 1 }));
  if (!boxes.length) return { blocks: [], rules, dropped, letter: L };
  // 3. Blocks: the leaves of XY-cut (order not used yet); a leaf with a crooked column gap is split by Breuel.
  const leaves = xyCutLeaves(boxes, { rules, minGapX: 1.5 * L, minGapY: 1.2 * L, ruleSpan: 0.6 });
  const groups: number[][] = [];
  for (const lf of leaves) {
    const lb = lf.map(i => boxes[i]!), u = union(lb);
    const gt = u.y1 - u.y0 >= 6 * L && u.x1 - u.x0 >= 20 * L ? gutter(lb, 1.2 * L, Math.max(4 * L, 0.5 * (u.y1 - u.y0)), L) : null;
    if (!gt) { groups.push(lf); continue; }
    const cy = (b: Box) => (b.y0 + b.y1) / 2, cx = (b: Box) => (b.x0 + b.x1) / 2;
    const above = lf.filter(i => cy(boxes[i]!) < gt.y0), below = lf.filter(i => cy(boxes[i]!) > gt.y1);
    const mid = lf.filter(i => !above.includes(i) && !below.includes(i));
    for (const part of [above, mid.filter(i => cx(boxes[i]!) < gt.x0), mid.filter(i => cx(boxes[i]!) >= gt.x0), below]) if (part.length) groups.push(part);
  }
  // Dense blocks are pictures or codes the size test missed.
  const blocksAll = groups.map(gp => {
    const u = union(gp.map(i => boxes[i]!));
    let ink = 0; for (const i of gp) ink += text[i]!.n;
    // Line-like pieces (a picture's or a box's edge: six times longer than thick) and specks are no text.
    const lineish = gp.every(i => { const b = boxes[i]!, bw = b.x1 - b.x0, bh = b.y1 - b.y0; return Math.max(bw, bh) >= 6 * Math.min(bw, bh) || (bw <= L / 4 && bh <= L / 4); });
    const hs = gp.map(i => boxes[i]!.y1 - boxes[i]!.y0).sort((a, b) => a - b);
    return { ...u, n: gp.length, ink: ink / Math.max(1, area(u)), lineish, tall: hs[Math.min(hs.length - 1, Math.floor(hs.length * 0.9))]! };
  });
  // Dense blocks (ink over two fifths of the box, taller and wider than two letters) are pictures the size test missed.
  // So are flat rows of marks (a dashed line: no text line is under half a letter tall) and a lone solid blob.
  const junk = (b: (typeof blocksAll)[number]) => b.lineish || (b.ink > 0.4 && b.x1 - b.x0 > 2 * L && b.y1 - b.y0 > 2 * L)
    || b.y1 - b.y0 <= 0.45 * L || (b.n === 1 && b.ink > 0.6 && b.x1 - b.x0 > 1.2 * L && b.y1 - b.y0 > 1.2 * L);
  for (const b of blocksAll.filter(junk)) dropped.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
  const kept = blocksAll.filter(b => !junk(b));
  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1]! : 0; };
  // A heading: one line, alone on its row, whose tallest letters (90th percentile) are at least 15% taller than most
  // blocks'.
  const pageTall = med(kept.map(b => b.tall));
  const blocks: Block[] = kept.map(b => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, n: b.n, heading: b.y1 - b.y0 < 1.6 * b.tall && b.tall >= 1.15 * pageTall && !kept.some(o => o !== b && yOver(o, b) > 0) }));
  return { blocks: readingOrder(blocks, rules, L), rules, dropped, letter: L };
}

/** Total length covered by the spans [from, to] (overlaps counted once). */
function covered(spans: number[][]): number {
  let t = 0, end = -Infinity;
  for (const [a, b] of spans.filter(([a, b]) => b! > a!).sort((p, q) => p[0]! - q[0]!)) { if (b! <= end) continue; t += b! - Math.max(a!, end); end = b!; }
  return t;
}

/** Reading order: the page is first split along ruled lines (a rule across most of a region, with blocks on both
 * sides: rows before columns), then each ruled region is ordered by XY-Cut++ (see the head of this file). */
export function readingOrder(blocks: Block[], rules: Rule[], L: number): Block[] {
  if (blocks.length <= 1) return blocks;
  const R = union(blocks), cy = (b: Box) => (b.y0 + b.y1) / 2, cx = (b: Box) => (b.x0 + b.x1) / 2;
  for (const dir of ['h', 'v'] as const) for (const r of rules) {
    if (r.dir !== dir) continue;
    const pos = (q: Rule) => dir === 'h' ? (q.y0 + q.y1) / 2 : (q.x0 + q.x1) / 2, at = pos(r);
    // A line broken into pieces (blur, a cell's text touching it) counts as one: the pieces at the same height.
    const line = rules.filter(q => q.dir === dir && Math.abs(pos(q) - at) <= L / 2);
    const cover = covered(line.map(q => dir === 'h' ? [Math.max(q.x0, R.x0), Math.min(q.x1, R.x1)] : [Math.max(q.y0, R.y0), Math.min(q.y1, R.y1)]));
    const spans = dir === 'h' ? cover >= 0.6 * (R.x1 - R.x0) && at > R.y0 && at < R.y1 : cover >= 0.6 * (R.y1 - R.y0) && at > R.x0 && at < R.x1;
    if (!spans) continue;
    const c = dir === 'h' ? cy : cx, a = blocks.filter(b => c(b) < at), z = blocks.filter(b => c(b) >= at);
    if (a.length && z.length) return [...readingOrder(a, rules, L), ...readingOrder(z, rules, L)];
  }
  return regionOrder(blocks, L);
}

/** Runs of two or more rows next to each other, each row three or more one-line blocks (at most 1.8 letters tall) that
 * no other block reaches into: the cells of a form or table drawn without lines. Two blocks side by side are as likely
 * two columns of short lines, which read column by column, so they are left to XY-cut. */
export function gridRuns(blocks: Block[], L: number): Block[][][] {
  const one = (b: Block) => b.y1 - b.y0 <= 1.8 * L;
  const sorted = [...blocks].sort((a, b) => a.y0 - b.y0), rows: Block[][] = [];
  for (const b of sorted) {
    const r = rows.find(r => r.some(o => yOver(o, b) > 0.5 * Math.min(o.y1 - o.y0, b.y1 - b.y0)));
    if (r) r.push(b); else rows.push([b]);
  }
  const ok = (r: Block[]) => r.length >= 3 && r.every(one) && !blocks.some(o => !r.includes(o) && r.some(b => yOver(o, b) > 0));
  rows.sort((a, b) => Math.min(...a.map(x => x.y0)) - Math.min(...b.map(x => x.y0)));
  const runs: Block[][][] = [];
  let cur: Block[][] = [];
  for (const r of rows) { if (ok(r)) cur.push(r); else { if (cur.length >= 2) runs.push(cur); cur = []; } }
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

/** XY-Cut++ ordering of the blocks of one region (see the head of this file). */
export function regionOrder(blocks: Block[], L: number): Block[] {
  if (blocks.length <= 1) return blocks;
  const widths = blocks.map(b => b.x1 - b.x0).sort((a, b) => a - b), T = 1.3 * widths[widths.length >> 1]!;
  // Cross-layout: wider than most and lying over two blocks that sit side by side (two columns), not two blocks of one
  // column.
  const cross = (b: Block) => {
    if (b.x1 - b.x0 <= T) return false;
    const under = blocks.filter(o => o !== b && xOver(o, b) > 0);
    return under.some(p => under.some(q => q !== p && xOver(p, q) <= 0));
  };
  const masked = blocks.filter(b => cross(b) || b.heading), rest = blocks.filter(b => !masked.includes(b));
  if (!rest.length) return [...blocks].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  // Masked blocks alone on their row split the page into bands.
  const dividers = masked.filter(m => !rest.some(o => yOver(o, m) > 0)).sort((a, b) => a.y0 - b.y0);
  const cuts = dividers.map(m => (m.y0 + m.y1) / 2);
  const bands: Block[][] = Array.from({ length: cuts.length + 1 }, () => []);
  for (const b of rest) { const c = (b.y0 + b.y1) / 2; let k = 0; while (k < cuts.length && c > cuts[k]!) k++; bands[k]!.push(b); }
  const order: Block[] = [];
  for (const band of bands) {
    if (!band.length) continue;
    const u = union(band), inBand = masked.filter(m => yOver(m, u) > 0 && !dividers.includes(m));
    const dense = inBand.reduce((s, m) => s + area(m), 0) / Math.max(1, band.reduce((s, b) => s + area(b), 0));
    // A grid of one-line cells (a form or table without ruled lines) is ordered as one unit, then read row by row.
    const grids = gridRuns(band, L), inGrid = new Set(grids.flat(2));
    const units: Block[][] = [...band.filter(b => !inGrid.has(b)).map(b => [b]), ...grids.map(rows => rows.flatMap(r => [...r].sort((a, b) => a.x0 - b.x0)))];
    for (const i of xyCutOrder(units.map(union), { prefer: dense > 0.9 ? 'y' : 'x', minGapX: L / 2, minGapY: L / 2 })) order.push(...units[i]!);
  }
  // Masked blocks back in: before the first ordered block below it that it lies over; else after the last above it.
  for (const m of [...masked].sort((a, b) => a.y0 - b.y0)) {
    let at = order.findIndex(o => o.y0 >= m.y1 - L / 2 && (xOver(o, m) > 0 || dividers.includes(m)));
    if (at < 0) { const above = order.map((o, i) => [o, i] as const).filter(([o]) => o.y1 <= m.y0 + L / 2); at = above.length ? Math.max(...above.map(([, i]) => i)) + 1 : 0; }
    order.splice(at, 0, m);
  }
  return order;
}

/** One block as Tesseract's rectangle. */
export type Rect = { left: number; top: number; width: number; height: number };
/** The text blocks of a cleaned page in reading order, each with a margin of half a letter (the page's table and
 *  the ruling lines the clean-up took out are passed on as rules). */
export function blockRects(g: Gray, info: PrepInfo): Rect[] {
  const seg = segment(g, info.letter, [...tableRules(info.table), ...(info.ruled ?? [])]), pad = Math.round(seg.letter / 2);
  return seg.blocks.map(b => {
    const left = Math.max(0, Math.floor(b.x0) - pad), top = Math.max(0, Math.floor(b.y0) - pad);
    return { left, top, width: Math.min(g.w, Math.ceil(b.x1) + pad) - left, height: Math.min(g.h, Math.ceil(b.y1) + pad) - top };
  });
}
