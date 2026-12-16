// Turns Tesseract's lines of words into the page text, with tables kept as rows (Sebin, 12-14, group 10): a ruled
// table found by the clean-up (engines/ocrprep) becomes one line per row with tab-separated cells; without rules, three
// or more lines whose word gaps line up are taken as a table the same way. Either way the page is flagged, because a
// table's rows can be lost while Tesseract's confidence stays high.
import { alignedRows, ruledRows, type Table, type Word } from '@/engines/ocrprep/prep';

export { toLines, type OcrLine } from '@/engines/tesseract';
import type { OcrLine } from '@/engines/tesseract';
import { xyCutOrder, type Box } from '@/engines/ocrprep/xycut';

/** How blocks are put in order: Tesseract's own order, or recursive XY-cut over Tesseract's block boxes (round 13). */
export type BlockOrder = 'tesseract' | 'xycut';

/** Each of Tesseract's blocks' rank in reading order by XY-cut over the blocks' boxes (the union of their words). */
export function blockRanks(lines: OcrLine[], letter: number): Map<number, number> {
  const boxes = new Map<number, Box>();
  for (const l of lines) for (const w of l.words) {
    const b = boxes.get(l.block);
    boxes.set(l.block, b ? { x0: Math.min(b.x0, w.x0), y0: Math.min(b.y0, w.y0), x1: Math.max(b.x1, w.x1), y1: Math.max(b.y1, w.y1) } : { x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1 });
  }
  const ids = [...boxes.keys()], rtl = lines.some(l => l.words.some(w => /[\u0590-\u08ff]/.test(w.text)));
  // Gaps narrower than half a letter are noise between neighbouring blocks, not a cut.
  const order = xyCutOrder(ids.map(i => boxes.get(i)!), { rtl, minGapX: Math.max(2, letter / 2), minGapY: Math.max(2, letter / 2) });
  return new Map(order.map((k, r) => [ids[k]!, r]));
}

/** The page text: paragraphs on their own lines, blocks apart by a blank line, tables as tab-separated rows.
 * `letter` is the letter height in the image Tesseract read, to judge how wide a gap between cells is. */
/** plain: no tables found from the words alone and no text columns split out of Tesseract's lines (the column fix,
 *  Sebin 12-16: on forms those split labels from their values); the column path finds columns itself. */
export function pageText(lines: OcrLine[], table: Table | null, letter: number, order: BlockOrder = 'tesseract', plain = false): { text: string; table: boolean } {
  const parts: { line: number; text: string; block: number; para: number }[] = [];
  let found = false;
  const inBox = (w: Word, t: Table) => { const [x, y, bw, bh] = t.box, cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return cx >= x && cx <= x + bw && cy >= y && cy <= y + bh; };
  const used = new Set<number>();
  if (table) {
    const tl = lines.map((l, i) => [l, i] as const).filter(([l]) => l.words.every(w => inBox(w, table)));
    const rows = ruledRows(table, tl.flatMap(([l]) => l.words), Math.max(8, letter * 1.5));
    if (rows.length) {
      found = true;
      const first = tl[0]![1];
      tl.forEach(([, i]) => used.add(i));
      rows.forEach((r, k) => parts.push({ line: first + k / 1000, text: r, block: lines[first]!.block, para: -1 }));
    }
  }
  // Text columns Tesseract read across (short columns can look like one block to it): each column's lines in turn.
  for (const run of plain ? [] : textColumns(lines.map((l, i) => [l, i] as const).filter(([, i]) => !used.has(i)), letter)) {
    const n = run.lines.length;
    run.cols.forEach((col, c) => col.forEach((t, k) => { if (t) parts.push({ line: run.lines[0]! + (c * n + k + 1) / (10 * n * run.cols.length + 10), text: t, block: -1 - run.lines[0]! * 10 - c, para: 0 }); }));
    run.lines.forEach(i => used.add(i));
  }
  const rest = lines.map((l, i) => [l, i] as const).filter(([, i]) => !used.has(i));
  // Gaps between cells are wider than a letter and a half; columns line up within a letter.
  const runs = plain ? [] : alignedRows(rest.map(([l]) => l.words), Math.max(8, letter * 1.5), Math.max(6, letter));
  const inRun = new Map<number, string[] | null>();
  for (const r of runs) { inRun.set(rest[r.first]![1], r.rows); for (let k = r.first + 1; k <= r.last; k++) inRun.set(rest[k]![1], null); }
  if (runs.length) found = true;
  for (const [l, i] of rest) {
    const rr = inRun.get(i);
    if (rr === null) continue;
    if (rr) { rr.forEach((r, k) => parts.push({ line: i + k / 1000, text: r, block: l.block, para: -1 })); continue; }
    // Words in Tesseract's own order, which is reading order (right to left in Arabic).
    parts.push({ line: i, text: l.words.map(w => w.text).join(' '), block: l.block, para: l.para });
  }
  // Each part keeps its place among its own block's lines; blocks go in the chosen order.
  const rank = order === 'xycut' ? blockRanks(lines, letter) : null;
  const key = (p: (typeof parts)[number]) => rank ? (rank.get(lines[Math.floor(p.line)]!.block) ?? 0) : 0;
  parts.sort((a, b) => key(a) - key(b) || a.line - b.line);
  let text = '', prev: (typeof parts)[number] | null = null;
  for (const p of parts) {
    if (prev) text += p.block !== prev.block ? '\n\n' : '\n';
    text += p.text; prev = p;
  }
  return { text, table: found };
}

/** Median word height in a page's lines, as the letter height when the clean-up did not measure it. */
export function wordHeight(lines: OcrLine[]): number {
  const hs = lines.flatMap(l => l.words.map(w => w.y1 - w.y0)).filter(h => h > 0).sort((a, b) => a - b);
  return hs.length ? hs[hs.length >> 1]! : 20;
}


/** Runs of three or more lines that share a gutter wider than three letters, with prose on each side (most pieces
 * two words or more, few digits): text columns, not a table. Returns each run's line numbers and its columns' lines,
 * in reading order (right to left for Arabic). */
export function textColumns(rest: (readonly [OcrLine, number])[], letter: number): { lines: number[]; cols: string[][] }[] {
  const wide = Math.max(24, letter * 3);
  // Each line's wide gaps as [from, to]; lines share a gutter where their gaps overlap by at least a letter.
  const gutters = rest.map(([l]) => {
    const s = [...l.words].sort((a, b) => a.x0 - b.x0), g: [number, number][] = [];
    for (let i = 1; i < s.length; i++) if (s[i]!.x0 - s[i - 1]!.x1 > wide) g.push([s[i - 1]!.x1, s[i]!.x0]);
    return g;
  });
  const meet = (a: [number, number][], b: [number, number][]) => a.flatMap(([x0, x1]) => b.map(([y0, y1]) => [Math.max(x0, y0), Math.min(x1, y1)] as [number, number])).filter(([p, q]) => q - p >= Math.max(8, letter));
  const out: { lines: number[]; cols: string[][] }[] = [];
  for (let i = 0; i < rest.length;) {
    let cut = gutters[i]!, j = i + 1;
    while (j < rest.length && cut.length) { const s = meet(cut, gutters[j]!); if (!s.length) break; cut = s; j++; }
    if (j - i >= 3 && cut.length) {
      const edges = cut.map(([p, q]) => (p + q) / 2).sort((a, b) => a - b), run = rest.slice(i, j);
      const rtl = run.some(([l]) => l.words.some(w => /[\u0590-\u08ff]/.test(w.text)));
      const cols: string[][] = Array.from({ length: edges.length + 1 }, () => []);
      for (const [l] of run) {
        const cells: string[][] = Array.from({ length: edges.length + 1 }, () => []);
        // Tesseract's own word order within a column (reading order, right to left in Arabic).
        for (const w of l.words) { const m = (w.x0 + w.x1) / 2; let c = 0; while (c < edges.length && m > edges[c]!) c++; cells[c]!.push(w.text); }
        cells.forEach((c, k) => cols[k]!.push(c.join(' ')));
      }
      const pieces = cols.flat().filter(Boolean), chars = pieces.join('');
      const prose = pieces.filter(p => p.split(' ').length >= 2).length >= pieces.length * 0.6 && (chars.match(/[\p{N}]/gu)?.length ?? 0) < chars.length * 0.3;
      if (prose) { out.push({ lines: run.map(([, k]) => k), cols: rtl ? cols.reverse() : cols }); i = j; continue; }
    }
    i++;
  }
  return out;
}
