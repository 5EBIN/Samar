// OCR router vs pure PaddleOCR (Sebin 12-16): the route rules (gutters, forms, receipts, cards), the one score every
// read is judged by, the router's line helpers, the PaddleOCR pre/post-processing (dictionary, CTC decode, DB boxes)
// and the same-row rule (item 3: DOB before Gender). The engine runs on real pages are in scripts/ocr-eval/v3.eval.ts.
import { describe, expect, it } from 'vitest';
import type { Bin } from '@/engines/ocrprep/prep';
import { gutters, isForm, isReceipt, routeOf } from '@/engines/ocrprep/route';
import { ctcDecode, dbBoxes, dictionary } from '@/engines/ppocr/prep';
import { asOcrLine, foldSpecks, judge, pagePoint, rowsOf, withMarkers } from '@/tools/ocr/router';
import { inPlanOrder } from '@/tools/ocr/tool';
import { PHOTO, QR } from '@/tools/ocr/columns';

type Box = { x0: number; y0: number; x1: number; y1: number };
const L = 20, CW = 11; // letter height and letter width on the drawn pages

/** A page of ink: each line is a run of letters (CW-1 wide, L tall, 1 px apart) from x for n letters. */
function page(w: number, h: number, lines: { x: number; y: number; n: number; gapAt?: number; gap?: number }[]): Bin {
  const d = new Uint8Array(w * h);
  for (const l of lines) {
    let x = l.x;
    for (let i = 0; i < l.n; i++) {
      if (l.gapAt === i) x += l.gap ?? 0;
      for (let y = l.y; y < l.y + L; y++) for (let xx = x; xx < x + CW - 1; xx++) d[y * w + xx] = 1;
      x += CW;
    }
  }
  return { w, h, d };
}
const rows = (n: number, f: (i: number) => { x: number; n: number; gapAt?: number; gap?: number }) => Array.from({ length: n }, (_, i) => ({ y: 20 + i * 40, ...f(i) }));
const pieces = (b: Bin): Box[] => {
  // Letters as boxes (the page() drawing has no touching letters).
  const out: Box[] = [];
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.d[y * b.w + x] && !b.d[y * b.w + x - 1] && !(y && b.d[(y - 1) * b.w + x])) out.push({ x0: x, y0: y, x1: x + CW - 1, y1: y + L });
  return out;
};

describe('OCR router: which Tesseract path a page goes down', () => {
  it('finds the gutter between two columns, and none in a single column', () => {
    const two = page(700, 400, [...rows(8, () => ({ x: 20, n: 25 })), ...rows(8, () => ({ x: 380, n: 25 }))]);
    const g = gutters(two, { x0: 0, y0: 0, x1: 700, y1: 400 }, CW);
    expect(g).toHaveLength(1);
    expect(g[0]).toBeGreaterThan(20 + 25 * CW);
    expect(g[0]).toBeLessThan(380);
    const one = page(700, 400, rows(8, i => ({ x: 20, n: 50 - (i % 3) * 4 })));
    expect(gutters(one, { x0: 0, y0: 0, x1: 700, y1: 400 }, CW)).toEqual([]);
  });

  it('routes a single column to the classic path and two columns of three lines or more to the column path', () => {
    const one = page(700, 400, rows(8, i => ({ x: 20, n: 50 - (i % 3) * 4 })));
    expect(routeOf(one, [], [], L, CW)).toMatchObject({ path: 'classic', gutters: 0 });
    const two = page(700, 400, [...rows(8, () => ({ x: 20, n: 25 })), ...rows(8, () => ({ x: 380, n: 25 }))]);
    expect(routeOf(two, [], [], L, CW)).toMatchObject({ path: 'column', gutters: 1, columns: 2 });
  });

  it('keeps a card (a code or photo found) on the classic path, even with a gutter beside the photo', () => {
    const two = page(700, 400, [...rows(8, () => ({ x: 20, n: 25 })), ...rows(8, () => ({ x: 380, n: 25 }))]);
    expect(routeOf(two, [], [{ x0: 600, y0: 20, x1: 690, y1: 110 }], L, CW)).toMatchObject({ path: 'classic', card: true });
  });

  it('routes a form (label: value rows with one value edge) to the column path', () => {
    const form = page(700, 300, rows(5, i => ({ x: 20, n: 6 + i + 14, gapAt: 6 + i, gap: 200 - (6 + i) * CW })));
    const b = pieces(form);
    expect(isForm(b, L, CW)).toBe(true);
    expect(routeOf(form, [], [], L, CW)).toMatchObject({ path: 'column', form: true });
  });

  it('keeps a receipt (narrow text, amounts flush right) on the classic path', () => {
    // 30 characters wide: item names, and a 5-character amount ending at the right edge.
    const rec = page(500, 400, rows(8, i => ({ x: 20, n: 10 + (i % 3) + 5, gapAt: 10 + (i % 3), gap: (30 - 15 - (i % 3)) * CW })));
    const b = pieces(rec);
    const area = { x0: Math.min(...b.map(q => q.x0)), y0: Math.min(...b.map(q => q.y0)), x1: Math.max(...b.map(q => q.x1)), y1: Math.max(...b.map(q => q.y1)) };
    expect(isReceipt(b, area, CW)).toBe(true);
    expect(routeOf(rec, [], [], L, CW)).toMatchObject({ path: 'classic', receipt: true });
  });
});

describe('OCR router: the one score every read is judged by', () => {
  it('is weak under 70% confidence, under 0.7 real words, or when an ID number fails its check', () => {
    expect(judge(80, 0.9, false, '')).toMatchObject({ weak: false, score: 85 });
    expect(judge(69, 0.9, false, '').weak).toBe(true);
    expect(judge(90, 0.69, false, '').weak).toBe(true);
    // 6302 0385 9180 passes the Verhoeff check; 2345 6789 0123 does not.
    expect(judge(90, 0.9, true, 'Aadhaar 6302 0385 9180')).toMatchObject({ idFail: false, weak: false });
    const bad = judge(90, 0.9, true, 'Aadhaar 2345 6789 0123');
    expect(bad).toMatchObject({ idFail: true, weak: true });
    expect(bad.score).toBe(judge(90, 0.9, false, '').score - 25);
  });
});

describe('OCR router: line helpers', () => {
  it('folds a speck (a colon\'s dot, an anusvara) into the word beside it instead of reading it alone; a lone speck stays', () => {
    const runs = [{ box: { x0: 81, y0: 203, x1: 302, y1: 234 } }, { box: { x0: 296, y0: 196, x1: 302, y1: 202 } }, { box: { x0: 652, y0: 197, x1: 797, y1: 236 } }, { box: { x0: 1199, y0: 600, x1: 1202, y1: 605 } }];
    expect(foldSpecks(runs, 27).map(r => r.box)).toEqual([{ x0: 81, y0: 196, x1: 302, y1: 234 }, { x0: 652, y0: 197, x1: 797, y1: 236 }, { x0: 1199, y0: 600, x1: 1202, y1: 605 }]);
    expect(runs[0]!.box.y0).toBe(203); // the plan's runs are left as they were
  });

  const w = (text: string, x0: number, y0: number, x1 = x0 + 10 * text.length, y1 = y0 + 20) => ({ text, conf: 90, x0, y0, x1, y1 });

  it('maps a point onto a cleaned page (scale, then crop)', () => {
    const info = { scale: 2, angle: 0, turned: 0, size: [200, 100], turnedSize: [200, 100], crop: [10, 5, 180, 90], letter: 20, table: null, rulesRemoved: false } as never;
    expect(pagePoint(info, 50, 20)).toEqual([90, 35]);
  });

  it('puts one marker for a code or photo in its place and drops the words read inside it', () => {
    const lines = [{ block: 0, para: 0, words: [w('Name', 10, 10), w('#%&', 300, 10)] }, { block: 1, para: 0, words: [w('DOB', 10, 200)] }];
    const out = withMarkers(lines, [{ kind: 'qr', box: { x0: 280, y0: 0, x1: 400, y1: 120 } }]);
    expect(out.map(l => l.words.map(q => q.text).join(' '))).toEqual(['Name', QR, 'DOB']);
    expect(withMarkers(lines, [{ kind: 'photo', box: { x0: 0, y0: 300, x1: 100, y1: 400 } }]).at(-1)!.words[0]!.text).toBe(PHOTO);
  });

  it('spreads a PaddleOCR line\'s words over its box by character position, with their own confidence', () => {
    const l = asOcrLine({ box: { x0: 0, y0: 0, x1: 110, y1: 20 }, text: 'Hello world', conf: 0.9, script: 'latin', words: [{ text: 'Hello', conf: 0.95 }, { text: 'world', conf: 0.5 }], det: 0.9 }, 3);
    expect(l.block).toBe(3);
    expect(l.words.map(q => [q.text, q.conf, q.x0, q.x1])).toEqual([['Hello', 95, 0, 50], ['world', 50, 60, 110]]);
  });

  it('joins finder boxes side by side on one row, and keeps lines stacked in one column apart', () => {
    const line = (k: number, ...ws: ReturnType<typeof w>[]) => ({ block: k, para: 0, words: ws });
    const out = rowsOf([line(0, w('Total', 10, 100)), line(1, w('42.00', 300, 102)), line(2, w('DOB', 10, 10)), line(3, w('Gender', 10, 40))]);
    expect(out.map(l => l.words.map(q => q.text).join(' '))).toEqual(['DOB', 'Gender', 'Total 42.00']);
  });

  it('reads two lines stacked in one left-aligned column top to bottom, even when they overlap (item 3: DOB before Gender)', () => {
    // Tesseract's lines: Gender first, and its box overlaps DOB's by more than half a line.
    const lines = [{ block: 0, para: 0, words: [w('Gender:', 10, 32), w('Female', 90, 32)] }, { block: 0, para: 0, words: [w('DOB:', 10, 20), w('01/02/1990', 70, 20)] }];
    const blocks = [{ kind: 'text' as const, box: { x0: 0, y0: 0, x1: 400, y1: 100 } }];
    expect(inPlanOrder(lines, blocks).map(l => l.words.map(q => q.text).join(' '))).toEqual(['DOB: 01/02/1990', 'Gender: Female']);
    // Side by side on one row: left to right.
    const side = [{ block: 0, para: 0, words: [w('Female', 200, 22)] }, { block: 0, para: 0, words: [w('Gender:', 10, 20)] }];
    expect(inPlanOrder(side, blocks).map(l => l.words.map(q => q.text).join(' '))).toEqual(['Gender:', 'Female']);
  });
});

describe('PaddleOCR pre/post-processing', () => {
  it('reads the dictionary with or without the blank\'s empty first line, and adds the space class', () => {
    expect(dictionary('a\nb\nc\n', 5)).toEqual(['a', 'b', 'c', ' ']);
    expect(dictionary('\na\nb\nc\n', 5)).toEqual(['a', 'b', 'c', ' ']);
    expect(dictionary('a\nb\nc\n ', 5)).toEqual(['a', 'b', 'c', ' ']);
  });

  it('decodes CTC greedily: repeats and blanks dropped, confidence per text and per word', () => {
    const dict = ['a', 'b', ' '], C = 4;
    // Steps: a a blank a space b b
    const steps: [number, number][] = [[1, 0.9], [1, 0.8], [0, 0.99], [1, 0.7], [3, 0.95], [2, 0.6], [2, 0.5]];
    const p = new Float32Array(steps.length * C);
    steps.forEach(([c, v], t) => { for (let k = 0; k < C; k++) p[t * C + k] = k === c ? v : (1 - v) / (C - 1) * 0.5; });
    const r = ctcDecode(p, steps.length, C, dict);
    expect(r.text).toBe('aa b');
    expect(r.words.map(q => q.text)).toEqual(['aa', 'b']);
    expect(r.words[0]!.conf).toBeCloseTo(0.8, 5);
    expect(r.words[1]!.conf).toBeCloseTo(0.6, 5);
    expect(r.conf).toBeCloseTo((0.9 + 0.7 + 0.95 + 0.6) / 4, 5);
  });

  it('turns the finder\'s probability map into one grown box per line, in the image\'s pixels', () => {
    const W = 64, H = 32, prob = new Float32Array(W * H);
    for (let y = 10; y < 16; y++) for (let x = 8; x < 40; x++) prob[y * W + x] = 0.9;
    for (let y = 24; y < 25; y++) for (let x = 50; x < 52; x++) prob[y * W + x] = 0.9; // a speck: dropped
    const b = dbBoxes(prob, W, H, W, H, 128, 64);
    expect(b).toHaveLength(1);
    // Twice the map's size; grown on every side by DB's unclip.
    expect(b[0]!.x0).toBeLessThan(16); expect(b[0]!.x1).toBeGreaterThan(78);
    expect(b[0]!.y0).toBeLessThan(20); expect(b[0]!.y1).toBeGreaterThan(30);
    expect(b[0]!.score).toBeCloseTo(0.9, 5);
  });
});

describe('PaddleOCR background download (Sebin 12-17)', () => {
  it('fetches only what the chosen languages need, and nothing for Arabic', async () => {
    const { paddleFiles } = await import('@/tools/ocr/warm');
    const { PP_FILES, PP_BYTES } = await import('@/engines/ppocr/files');
    expect(paddleFiles(['eng']).map(f => f.url)).toEqual([expect.stringContaining('ort-wasm'), PP_FILES.det.url, PP_FILES.rec.latin.url, PP_FILES.dict.latin.url]);
    expect(paddleFiles(['eng', 'hin'])).toHaveLength(6);
    expect(paddleFiles(['ara'])).toEqual([]);
    expect(paddleFiles(['eng', 'ara'])).toEqual([]);
    expect(PP_BYTES).toBe(20_544_739);
  });
});
