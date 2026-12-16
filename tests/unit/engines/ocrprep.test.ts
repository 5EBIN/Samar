// OCR clean-up (engines/ocrprep, group 10 part 2.2), on drawn pages with known answers.
import { describe, expect, it } from 'vitest';
import { components, findTable, otsu, prepare, rotate, rules, sauvola, skewAngle, sourcePoint, threshold, toPgm, type Gray } from '@/engines/ocrprep/prep';
import { ocrprep, type OcrprepOutput } from '@/engines/ocrprep';

/** A letter: a 2 px outline (half filled, like real strokes; a solid block is not taken for a letter). */
const glyph = (d: Uint8Array, w: number, x: number, y: number, lw: number, lh = 12) => {
  for (let yy = y; yy < y + lh; yy++) for (let xx = x; xx < x + lw; xx++) if (yy < y + 2 || yy >= y + lh - 2 || xx < x + 2 || xx >= x + lw - 2) d[yy * w + xx] = 30;
};
/** A white page with rows of dark "letters" (12 px tall, 6 to 11 px wide, 3 px apart, words split by 9 px). */
function page(w = 900, h = 700, rows = 14, x0 = 60, lineGap = 34): Gray {
  const d = new Uint8Array(w * h).fill(235);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let r = 0; r < rows; r++) {
    const y = 60 + r * lineGap; let x = x0;
    while (x < w - 80) {
      const lw = 6 + Math.floor(rnd() * 6);
      glyph(d, w, x, y, lw);
      x += lw + 3; if (rnd() < 0.2) x += 9;
    }
  }
  return { w, h, d };
}
const box = (g: Gray, x0: number, y0: number, x1: number, y1: number, v = 30) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g.d[y * g.w + x] = v; };
/** Mean darkness of a box (0 white, 255 black). */
const ink = (g: Gray, x0: number, y0: number, x1: number, y1: number) => { let s = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += 255 - g.d[y * g.w + x]!; return s / ((x1 - x0) * (y1 - y0)); };

describe('OCR clean-up', () => {
  it('finds the skew of a tilted page and straightens it', () => {
    for (const deg of [-4, -2, 2.5, 4]) {
      const tilted = rotate(page(), deg);
      const found = skewAngle(threshold(tilted, otsu(tilted)));
      expect(Math.abs(Math.abs(found) - Math.abs(deg))).toBeLessThan(0.3);
      const r = prepare(tilted, { binarise: false });
      expect(Math.abs(Math.abs(r.info.turned) - Math.abs(deg))).toBeLessThan(0.3);
      // After clean-up the rows are level again.
      expect(Math.abs(skewAngle(threshold(r.image, otsu(r.image))))).toBeLessThan(0.3);
    }
    expect(Math.abs(skewAngle(threshold(page(), 128)))).toBeLessThan(0.1);
  });

  it('upscales small text to about 30 px letters and leaves a white border round the text', () => {
    const r = prepare(page(), { binarise: false });
    expect(r.info.scale).toBeCloseTo(2.5, 1); // 12 px letters to 30
    expect(r.info.letter).toBeGreaterThanOrEqual(28);
    expect(r.info.letter).toBeLessThanOrEqual(32);
    const pad = Math.max(16, r.info.letter), g = r.image;
    expect(ink(g, 0, 0, g.w, pad)).toBe(0);
    expect(ink(g, 0, g.h - pad, g.w, g.h)).toBe(0);
    expect(ink(g, 0, 0, pad, g.h)).toBe(0);
    expect(ink(g, g.w - pad, 0, g.w, g.h)).toBe(0);
    // The page's empty margins are cropped away, but no row is cut.
    const rowsSeen = components(threshold(g, 128)).filter(b => b.y1 - b.y0 > 20);
    expect(Math.min(...rowsSeen.map(b => b.y0))).toBeGreaterThan(pad - 1);
    expect(g.h).toBeLessThan(700 * 2.5 * 0.8);
  });

  it('removes specks and keeps letters (binarised)', () => {
    const g = page();
    for (let i = 0; i < 40; i++) box(g, 30 + i * 20, 650, 31 + i * 20, 651, 0); // one-pixel specks under the text
    const r = prepare(g);
    const b = threshold(r.image, 128);
    const small = components(b).filter(c => c.n < 9);
    expect(small).toEqual([]);
    expect(components(b).length).toBeGreaterThan(14 * 50);
  });

  it('finds a ruled table and takes its rules out of the image; a page of text has none', () => {
    expect(prepare(page()).info.table).toBeNull();
    const g = page(900, 700, 6);
    // A 4-column, 5-row grid below the text, 1 px rules, with letters in the cells.
    const tx = [60, 260, 460, 660, 840], ty = [300, 360, 420, 480, 540, 600];
    for (const y of ty) box(g, tx[0]!, y, tx[4]! + 1, y + 1);
    for (const x of tx) box(g, x, ty[0]!, x + 1, ty[5]! + 1);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 5; r++) for (let k = 0; k < 6; k++) glyph(g.d, g.w, tx[c]! + 20 + k * 11, ty[r]! + 24, 8);
    for (const binarise of [true, false]) {
      const r = prepare(g, { binarise });
      expect(r.info.table).not.toBeNull();
      expect(r.info.table!.cols.length).toBe(5);
      expect(r.info.rulesRemoved).toBe(true);
      // No long dark run is left where a rule was.
      const left = rules(threshold(r.image, 128), 200);
      expect(left.hor.length + left.ver.length).toBe(0);
    }
  });

  it('finds a table from horizontal rules alone (a photographed table often loses its verticals)', () => {
    const t = findTable([{ at: 100, from: 50, to: 850 }, { at: 160, from: 52, to: 848 }, { at: 220, from: 50, to: 851 }], []);
    expect(t).not.toBeNull();
    expect(findTable([{ at: 100, from: 50, to: 850 }, { at: 160, from: 300, to: 848 }], [])).toBeNull();
  });

  it('maps a point of the cleaned page back to where it was on the page as given', () => {
    const g = rotate(page(), 3);
    box(g, 500, 400, 506, 406, 0); // a mark
    const r = prepare(g, { binarise: false });
    // Find the mark in the output: the darkest 6 px square near where it should be.
    const want = [503, 403];
    let best = [0, 0], bestInk = -1;
    for (let y = 0; y + 15 < r.image.h; y += 2) for (let x = 0; x + 15 < r.image.w; x += 2) {
      const [sx, sy] = sourcePoint(r.info, x + 7, y + 7);
      if (Math.hypot(sx - want[0]!, sy - want[1]!) > 12) continue;
      const v = ink(r.image, x, y, x + 15, y + 15); if (v > bestInk) { bestInk = v; best = [x + 7, y + 7]; }
    }
    const [sx, sy] = sourcePoint(r.info, best[0]!, best[1]!);
    expect(Math.hypot(sx - want[0]!, sy - want[1]!)).toBeLessThan(4);
  });

  it('Sauvola threshold matches a direct computation', () => {
    const g = page(120, 90, 2);
    for (let i = 0; i < g.d.length; i++) g.d[i] = Math.max(0, g.d[i]! - (i % 120)); // a shading gradient
    const win = 15, b = sauvola(g, win), h = win >> 1;
    let differ = 0;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      let s = 0, q = 0, n = 0;
      for (let yy = Math.max(0, y - h); yy <= Math.min(g.h - 1, y + h); yy++) for (let xx = Math.max(0, x - h); xx <= Math.min(g.w - 1, x + h); xx++) { const v = g.d[yy * g.w + xx]!; s += v; q += v * v; n++; }
      const m = s / n, sd = Math.sqrt(Math.max(0, q / n - m * m)), t = m * (1 + 0.34 * (sd / 128 - 1));
      if ((g.d[y * g.w + x]! <= t ? 1 : 0) !== b.d[y * g.w + x]) differ++;
    }
    expect(differ).toBe(0);
  });

  it('the engine refuses images that are too large or the wrong size, and returns a PGM', async () => {
    const g = page(300, 200, 4), rgba = new Uint8Array(300 * 200 * 4);
    for (let i = 0; i < g.d.length; i++) rgba.set([g.d[i]!, g.d[i]!, g.d[i]!, 255], i * 4);
    const out = await ocrprep.run({ op: 'prepare', rgba, w: 300, h: 200, photo: true }, {} as never, new AbortController().signal, () => {});
    expect(new TextDecoder().decode((out as OcrprepOutput).pgm.subarray(0, 2))).toBe('P5');
    await expect(ocrprep.run({ op: 'prepare', rgba, w: 301, h: 200, photo: true }, {} as never, new AbortController().signal, () => {})).rejects.toThrow();
    await expect(ocrprep.run({ op: 'prepare', rgba: new Uint8Array(4), w: 5000, h: 1, photo: true }, {} as never, new AbortController().signal, () => {})).rejects.toThrow();
    expect(toPgm({ w: 2, h: 1, d: new Uint8Array([0, 255]) })).toEqual(new Uint8Array([...new TextEncoder().encode('P5\n2 1\n255\n'), 0, 255]));
  });
});
