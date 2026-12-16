// Round 13 part C: reading order and segmentation (our own code, no model): XY-cut, Breuel's whitespace
// rectangles, the segmentation of a cleaned page, and reading the blocks one by one.
import { describe, expect, it } from 'vitest';
import { gaps, xyCutOrder, type Box, type Rule } from '@/engines/ocrprep/xycut';
import { gutter, whiteRects } from '@/engines/ocrprep/whitespace';
import { gridRuns, readingOrder, segment, type Block } from '@/engines/ocrprep/segment';
import path from 'node:path';
import sharp from 'sharp';
import { prepare, type Gray } from '@/engines/ocrprep/prep';
import { joinBlocks, leadingLang, readBlocks, tableRow, type Lang, type Rect } from '@/tools/ocr/segmented';

const bx = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const blk = (x0: number, y0: number, x1: number, y1: number, heading = false): Block => ({ x0, y0, x1, y1, n: 5, heading });
/** Lines of word boxes filling a column, 20 px letters. */
function column(x0: number, x1: number, y0: number, lines: number): Box[] {
  const out: Box[] = [];
  for (let l = 0; l < lines; l++) for (let x = x0; x + 60 <= x1; x += 80) out.push(bx(x, y0 + l * 30, x + 60, y0 + l * 30 + 20));
  return out;
}

describe('XY-cut', () => {
  it('finds the white gaps between spans', () => {
    expect(gaps([[0, 10], [5, 20], [30, 40], [50, 60]])).toEqual([[20, 30], [40, 50]]);
  });
  it('reads a left column to the end before the right one', () => {
    const left = column(0, 400, 0, 6), right = column(500, 900, 0, 6);
    const order = xyCutOrder([...right, ...left], { minGapX: 30, minGapY: 15 });
    const first = order.slice(0, left.length).map(i => [...right, ...left][i]!);
    expect(first.every(b => b.x1 <= 400)).toBe(true);
  });
  it('reads the right column first in a right-to-left page', () => {
    const left = column(0, 400, 0, 4), right = column(500, 900, 0, 4), all = [...left, ...right];
    const order = xyCutOrder(all, { rtl: true, minGapX: 30, minGapY: 15 });
    expect(all[order[0]!]!.x0).toBeGreaterThanOrEqual(500);
  });
  it('cuts at a ruled line before a white gap', () => {
    // Two rows of two cells; a ruled line between the rows; the columns are further apart than the rows.
    const cells = [bx(0, 0, 100, 20), bx(400, 0, 500, 20), bx(0, 40, 100, 60), bx(400, 40, 500, 60)];
    const rules: Rule[] = [{ dir: 'h', x0: 0, x1: 500, y0: 29, y1: 31 }];
    expect(xyCutOrder(cells, { rules, minGapX: 30, minGapY: 5 })).toEqual([0, 1, 2, 3]);
    expect(xyCutOrder(cells, { minGapX: 30, minGapY: 5 })).toEqual([0, 2, 1, 3]);
  });
});

describe('Whitespace rectangles (Breuel)', () => {
  it('finds the largest white rectangle that a test accepts', () => {
    const obstacles = [bx(0, 0, 100, 100), bx(200, 0, 300, 100)];
    const r = whiteRects(bx(0, 0, 300, 100), obstacles, { minWidth: 10, minHeight: 10 }, () => true);
    expect(r).toEqual(bx(100, 0, 200, 100));
  });
  it('finds a crooked column gutter that no straight cut finds', () => {
    // Two columns whose gap moves 40 px to the right half way down, with a line crossing at the top.
    const left = [...column(0, 380, 100, 6), ...column(0, 420, 280, 6)];
    const right = [...column(460, 900, 100, 6), ...column(500, 900, 280, 6)];
    const g = gutter([bx(0, 0, 900, 20), ...left, ...right], 30, 200, 20);
    expect(g).not.toBeNull();
    expect(g!.x0).toBeGreaterThanOrEqual(380);
    expect(g!.x1).toBeLessThanOrEqual(500);
  });
  it('finds no gutter in one column of text', () => {
    expect(gutter(column(0, 900, 0, 10), 30, 100, 20)).toBeNull();
  });
});

describe('Reading order (XY-Cut++ ideas)', () => {
  it('puts a heading across two columns before them, and the columns one after the other', () => {
    const h = blk(0, 0, 600, 40, true), a = blk(0, 80, 280, 400), b = blk(320, 80, 600, 400), c = blk(0, 440, 600, 470, true), d = blk(0, 500, 280, 800), e = blk(320, 500, 600, 800);
    expect(readingOrder([e, d, c, b, a, h], [], 20)).toEqual([h, a, b, c, d, e]);
  });
  it('reads a grid of one-line cells (a form without lines) row by row', () => {
    const rows = [0, 70, 140].map(y => [20, 230, 650, 870].map((x, i) => blk(x, y, x + (i === 1 ? 260 : 140), y + 24)));
    expect(gridRuns(rows.flat(), 19)).toHaveLength(1);
    expect(readingOrder([...rows[2]!, ...rows[0]!, ...rows[1]!], [], 19)).toEqual(rows.flat());
  });
  it('reads two columns of short lines column by column, not as a grid', () => {
    const left = [0, 80, 160, 240].map(y => blk(60, y, 360, y + 25)), right = [0, 80, 160, 240].map(y => blk(760, y, 1040, y + 25));
    expect(gridRuns([...left, ...right], 20)).toEqual([]);
    expect(readingOrder([...right, ...left], [], 20)).toEqual([...left, ...right]);
  });
  it('does not take two columns of paragraphs for a grid', () => {
    expect(gridRuns([blk(0, 0, 280, 200), blk(320, 0, 600, 200), blk(0, 240, 280, 400), blk(320, 240, 600, 400)], 20)).toEqual([]);
  });
  it('splits along a ruled line broken into pieces before a column line', () => {
    const a = blk(10, 10, 200, 40), b = blk(310, 10, 500, 40), c = blk(10, 110, 200, 140), d = blk(310, 110, 500, 140);
    const rules: Rule[] = [
      { dir: 'h', x0: 0, x1: 180, y0: 74, y1: 76 }, { dir: 'h', x0: 175, x1: 360, y0: 75, y1: 77 }, { dir: 'h', x0: 355, x1: 510, y0: 74, y1: 76 },
      { dir: 'v', x0: 255, x1: 257, y0: 0, y1: 150 },
    ];
    expect(readingOrder([d, c, b, a], rules, 20)).toEqual([a, b, c, d]);
  });
});

/** A white page: `ink` filled, `letters` drawn as letter-like strokes (an L-shape and a bar, about as much ink as
 *  print), `outline` as 2 px frames. */
function page(w: number, h: number, ink: Box[], outline: Box[] = [], letters: Box[] = []): Gray {
  const d = new Uint8Array(w * h).fill(255);
  for (const b of ink) for (let y = b.y0; y < b.y1; y++) d.fill(0, y * w + b.x0, y * w + b.x1);
  for (const b of letters) for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) if (x < b.x0 + 3 || y >= b.y1 - 3 || (y >= b.y0 + 8 && y < b.y0 + 11)) d[y * w + x] = 0;
  for (const b of outline) for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) if (y < b.y0 + 2 || y >= b.y1 - 2 || x < b.x0 + 2 || x >= b.x1 - 2) d[y * w + x] = 0;
  return { w, h, d };
}
/** Letter-sized marks (20 px tall, 12 wide, 4 apart) in lines 34 px apart, words 10 px apart; each line starts a
 *  little further in, as words of different lengths would. */
function text(x0: number, y0: number, lines: number, width: number): Box[] {
  const out: Box[] = [];
  for (let l = 0; l < lines; l++) for (let x = x0 + (l * 5) % 16, k = 0; x + 12 <= x0 + width; x += 16, k++) { if (k % 6 === 5) { x += 6; continue; } out.push(bx(x, y0 + l * 34, x + 12, y0 + l * 34 + 20)); }
  return out;
}

describe('Segmentation of a cleaned page', () => {
  it('finds two columns of paragraphs and reads the left one first', () => {
    const g = page(1000, 500, [], [], [...text(40, 40, 8, 400), ...text(560, 40, 8, 400)]);
    const s = segment(g, 20);
    expect(s.blocks).toHaveLength(2);
    expect(s.blocks[0]!.x1).toBeLessThan(500);
  });
  it('drops a code-like square of dense ink and keeps the text beside it', () => {
    const qr: Box[] = [];
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if ((x * 7 + y * 3) % 5 < 3) qr.push(bx(600 + x * 12, 60 + y * 12, 612 + x * 12, 72 + y * 12));
    // Three finder squares in the corners, as a QR code has.
    const finder = (x: number, y: number) => [bx(x, y, x + 36, y + 36)];
    const g = page(1000, 300, [...finder(600, 60), ...finder(684, 60), ...finder(600, 144), ...qr.filter(b => !(b.x0 < 636 && b.y0 < 96) && !(b.x0 >= 684 && b.y0 < 96) && !(b.x0 < 636 && b.y0 >= 144))], [], text(40, 60, 4, 400));
    const s = segment(g, 20);
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0]!.x1).toBeLessThan(500);
    expect(s.dropped.some(b => b.x0 <= 600 && b.x1 >= 720)).toBe(true);
  });
  it('takes no ruled line from letters stacked exactly in line (monospaced text)', () => {
    const lines: Box[] = [];
    for (let l = 0; l < 8; l++) for (let x = 40; x < 900; x += 16) lines.push(bx(x, 40 + l * 30, x + 12, 40 + l * 30 + 20));
    const s = segment(page(1000, 320, [], [], lines), 20);
    expect(s.rules.filter(r => r.dir === 'v')).toEqual([]);
    expect(s.blocks).toHaveLength(1);
  });
  it('keeps the text inside a drawn box whose border the line search misses (a blurred small image)', () => {
    const g = page(1000, 500, [], [bx(60, 60, 500, 300)], text(100, 100, 4, 300));
    const s = segment(g, 20);
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0]!.x0).toBeGreaterThanOrEqual(90);
  });
  it('takes no ruled line from a Devanagari headline (letters hang from it)', async () => {
    const { data, info } = await sharp(path.join(import.meta.dirname, '../../fixtures/ocr/hindi.png')).greyscale().raw().toBuffer({ resolveWithObject: true });
    const pr = prepare({ w: info.width, h: info.height, d: new Uint8Array(data) }, { binarise: false });
    const s = segment(pr.image, pr.info.letter);
    expect(s.rules).toEqual([]);
    expect(s.blocks).toHaveLength(3);
  });
  it('drops a dashed cut line', () => {
    const dashes: Box[] = [];
    for (let x = 40; x < 900; x += 20) dashes.push(bx(x, 200, x + 10, 203));
    const s = segment(page(1000, 400, dashes, [], [...text(40, 40, 3, 400), ...text(40, 260, 3, 400)]), 20);
    expect(s.blocks.every(b => b.y1 - b.y0 > 10)).toBe(true);
    expect(s.blocks).toHaveLength(2);
  });
});

describe('Reading the blocks', () => {
  it('names the language whose script clearly leads', () => {
    expect(leadingLang('नमूना पहचान पत्र', ['hin', 'eng'])).toBe('hin');
    expect(leadingLang('Sample identity card', ['hin', 'eng'])).toBe('eng');
    expect(leadingLang('नाम / Name', ['hin', 'eng'])).toBeNull();
    expect(leadingLang('1234 5678', ['hin', 'eng'])).toBeNull();
  });
  it('reads mixed blocks with both languages and single-script blocks again with one, grouped by language', async () => {
    const said: Record<string, string> = { '0': 'Hello there', '1': 'नमस्ते दुनिया', '2': 'नाम / Name', '3': 'Good day' };
    const calls: string[] = [];
    const rect = (i: number): Rect => ({ left: 0, top: i * 50, width: 100, height: 40 });
    const r = await readBlocks([0, 1, 2, 3].map(rect), ['hin', 'eng'], async (l: Lang[], q: Rect) => {
      const i = String(q.top / 50); calls.push(`${l.join('+')}:${i}`);
      return { text: said[i]!, conf: l.length === 1 ? 90 : 70 };
    });
    expect(calls).toEqual(['hin+eng:0', 'hin+eng:1', 'hin+eng:2', 'hin+eng:3', 'hin:1', 'eng:0', 'eng:3']);
    expect(r.text).toBe('Hello there\n\nनमस्ते दुनिया\n\nनाम / Name\n\nGood day');
    expect(r.confidence).toBe(Math.round((90 + 90 + 70 + 90) / 4));
  });
  it('keeps table rows as lines of tab-separated cells', () => {
    const t = { box: [0, 100, 400, 200] as [number, number, number, number], cols: [0, 200, 400], rows: [100, 150, 200] };
    const r = (x: number, y: number): Rect => ({ left: x, top: y, width: 100, height: 30 });
    expect(tableRow(t, r(10, 110))).toBe(0);
    expect(tableRow(t, r(210, 160))).toBe(1);
    expect(tableRow(t, r(10, 10))).toBe(-1);
    expect(joinBlocks([{ text: 'Title', row: -1 }, { text: 'Name', row: 0 }, { text: 'Asha\nVerma', row: 0 }, { text: 'City', row: 1 }, { text: 'Pune', row: 1 }, { text: 'Note', row: -1 }]))
      .toBe('Title\n\nName\tAsha Verma\nCity\tPune\n\nNote');
  });
});
