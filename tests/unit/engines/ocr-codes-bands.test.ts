// Sebin 12-16 OCR items 1 and 2: QR codes found by their three finder squares, from about 40 px; text on coloured
// bands re-made from the colour channel with the most contrast.
import { describe, expect, it } from 'vitest';
import { findQRs } from '@/engines/ocrprep/finder';
import { findBands, liftBands } from '@/engines/ocrprep/bands';
import { toGray, type Gray } from '@/engines/ocrprep/prep';

/** A 25-module code (finders in three corners, random modules elsewhere) drawn `side` px wide at (x0, y0). */
function code(g: Gray, x0: number, y0: number, side: number, seed = 5) {
  const n = 25, m = side / n, on = (r: number, c: number) => {
    for (const [fr, fc] of [[0, 0], [0, n - 7], [n - 7, 0]] as const) {
      const a = r - fr, b = c - fc;
      if (a >= -1 && a <= 7 && b >= -1 && b <= 7) {
        if (a < 0 || a > 6 || b < 0 || b > 6) return false;
        return a === 0 || a === 6 || b === 0 || b === 6 || (a >= 2 && a <= 4 && b >= 2 && b <= 4);
      }
    }
    seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 < 0.5;
  };
  const cells: boolean[] = []; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) cells.push(on(r, c));
  for (let y = 0; y < Math.ceil(side); y++) for (let x = 0; x < Math.ceil(side); x++) {
    const r = Math.min(n - 1, Math.floor(y / m)), c = Math.min(n - 1, Math.floor(x / m));
    if (cells[r * n + c]) g.d[(y0 + y) * g.w + x0 + x] = 10;
  }
}

describe('QR codes by finder patterns', () => {
  it('finds a code from 40 px up, and none on a page of text-like marks', () => {
    for (const side of [40, 64, 150]) {
      const g: Gray = { w: 300, h: 220, d: new Uint8Array(300 * 220).fill(245) };
      code(g, 120, 30, side);
      const qs = findQRs(g, 34);
      expect(qs.length).toBe(1);
      const q = qs[0]!;
      expect(Math.abs(q.x0 - 120)).toBeLessThanOrEqual(3); expect(Math.abs(q.y0 - 30)).toBeLessThanOrEqual(3);
      expect(Math.abs(q.x1 - (120 + side))).toBeLessThanOrEqual(4); expect(Math.abs(q.y1 - (30 + side))).toBeLessThanOrEqual(4);
    }
    // Rows of outlined boxes the size of letters: no code.
    const t: Gray = { w: 400, h: 200, d: new Uint8Array(400 * 200).fill(245) };
    for (let y = 10; y < 190; y += 24) for (let x = 10; x < 390; x += 14) for (let yy = 0; yy < 12; yy++) for (let xx = 0; xx < 10; xx++) if (yy < 2 || yy > 9 || xx < 2 || xx > 7) t.d[(y + yy) * 400 + x + xx] = 20;
    expect(findQRs(t, 34)).toEqual([]);
  });

  // Sebin 12-17: on a scanned page three finder-like letters far apart at a right angle made a "code" across the body
  // text, and the text inside it was dropped. Three lone finder squares on white: none at 40 finder sizes apart (past a
  // version-40 code) and none at 6 apart with nothing between them (a code is about half dark); a real code still is.
  it('finds no code from three lone finder-like marks on a page', () => {
    const finder = (g: Gray, x0: number, y0: number, m: number) => {
      for (let y = 0; y < 7 * m; y++) for (let x = 0; x < 7 * m; x++) {
        const a = Math.floor(y / m), b = Math.floor(x / m);
        if (a === 0 || a === 6 || b === 0 || b === 6 || (a >= 2 && a <= 4 && b >= 2 && b <= 4)) g.d[(y0 + y) * g.w + x0 + x] = 10;
      }
    };
    for (const gap of [40, 6]) {
      const m = 3, s = 7 * m, side = gap * s + s + 20;
      const g: Gray = { w: side, h: side, d: new Uint8Array(side * side).fill(245) };
      finder(g, 10, 10, m); finder(g, 10 + gap * s, 10, m); finder(g, 10, 10 + gap * s, m);
      expect(findQRs(g, 34)).toEqual([]);
    }
    const g: Gray = { w: 300, h: 220, d: new Uint8Array(300 * 220).fill(245) };
    code(g, 60, 30, 120);
    expect(findQRs(g, 34).length).toBe(1);
  });
});

describe('Text on coloured bands', () => {
  it('re-makes white letters on orange and on green as dark letters on white', () => {
    const w = 400, h = 120, rgba = new Uint8Array(w * h * 4).fill(255);
    const fill = (x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba.set([...c, 255], (y * w + x) * 4); };
    fill(20, 10, 380, 50, [244, 163, 64]); fill(20, 50, 380, 90, [63, 156, 73]);
    // White "letters": outlined boxes 20 px tall in each band.
    const letters: [number, number][] = [];
    for (const top of [20, 60]) for (let x = 30; x < 360; x += 18) { letters.push([x, top]); for (let y = top; y < top + 20; y++) for (let xx = x; xx < x + 12; xx++) if (y < top + 3 || y >= top + 17 || xx < x + 3 || xx >= x + 9) rgba.set([255, 255, 255, 255], (y * w + xx) * 4); }
    expect(findBands(rgba, w, h).length).toBe(2);
    const lum = toGray(rgba, w, h), out = liftBands(rgba, w, h, lum).gray;
    // Before: letter strokes on orange differ from the band by under 80 grey levels. After: black on white.
    const at = (g: Gray, x: number, y: number) => g.d[y * w + x]!;
    expect(at(lum, 31, 21) - at(lum, 25, 15)).toBeLessThan(80);
    for (const [x, top] of letters) { expect(at(out, x + 1, top + 1)).toBeLessThan(40); expect(at(out, x + 6, top + 10)).toBeGreaterThan(215); }
    expect(at(out, 25, 15)).toBeGreaterThan(215); expect(at(out, 25, 55)).toBeGreaterThan(215);
    // Outside the bands nothing changes.
    expect(at(out, 5, 100)).toBe(at(lum, 5, 100));
  });
  it('leaves a page with no coloured band as it was', () => {
    const w = 200, h = 80, rgba = new Uint8Array(w * h * 4).fill(250);
    for (let y = 20; y < 40; y++) for (let x = 20; x < 180; x += 3) rgba.set([10, 10, 10, 255], (y * w + x) * 4);
    const lum = toGray(rgba, w, h);
    expect(liftBands(rgba, w, h, lum).bands).toBe(0);
  });
});
