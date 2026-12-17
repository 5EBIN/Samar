// The OCR column fix (Sebin 12-16): the page plan's scale and crops, the whole-page read's reading order, and the
// rule that what was read is always shown (Sebin 12-16: never [unreadable]), and the ID check-digit notes. The real engine runs are in
// ocr.test.ts; these run the page plan (engines/ocrprep) and the pure helpers only.
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ocrprep, type CropsOutput, type PlanOutput } from '@/engines/ocrprep';
import { CROP_PAD } from '@/engines/ocrprep/plan';
import { inPlanOrder } from '@/tools/ocr/tool';
import { keepScript, linesText, offScript, PHOTO, QR, UNREADABLE } from '@/tools/ocr/columns';
import { idHints } from '@/tools/ocr/idcheck';

const FIX = path.resolve(import.meta.dirname, '../../fixtures/ocr');

/** Reads an 8-bit grey PNG (colour type 0, no interlace), as tests/fixtures/ocr/make.py writes them. */
function readGrey(file: string) {
  const b = fs.readFileSync(path.join(FIX, file)), w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (b[24] !== 8 || b[25] !== 0 || b[28] !== 0) throw new Error('test helper reads 8-bit grey PNGs only');
  const idat: Buffer[] = [];
  for (let o = 8; o < b.length;) { const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8); if (t === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)), px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)]!, row = raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1));
    for (let x = 0; x < w; x++) {
      const a = x ? px[y * w + x - 1]! : 0, up = y ? px[(y - 1) * w + x]! : 0, c = x && y ? px[(y - 1) * w + x - 1]! : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      px[y * w + x] = (row[x]! + pred) & 255;
    }
  }
  return { w, h, px };
}
const rgbaOf = (px: Uint8Array) => { const o = new Uint8Array(px.length * 4); px.forEach((v, i) => { o[4 * i] = o[4 * i + 1] = o[4 * i + 2] = v; o[4 * i + 3] = 255; }); return o; };
/** Width, height and pixels of a binary PGM (P5, 8-bit, as toPgm writes it). */
function pgm(b: Uint8Array) {
  const head = new TextDecoder().decode(b.subarray(0, 32)).split(/\s+/), w = Number(head[1]), h = Number(head[2]);
  return { w, h, d: b.subarray(b.length - w * h) };
}
const run = <T,>(input: unknown) => ocrprep.run(input as never, {} as never, new AbortController().signal, () => {}) as Promise<T>;

describe('Page plan: scale and crops (OCR column fix)', () => {
  it('measures the boxes on the page it returns: the scale matches the size, every box lies inside', async () => {
    for (const f of ['columns.png', 'table.png', 'photo.png']) {
      const { w, h, px } = readGrey(f);
      const plan = await run<PlanOutput>({ op: 'plan', rgba: rgbaOf(px), w, h, photo: f === 'photo.png' });
      expect(plan.info.size).toEqual([Math.round(w * plan.info.scale), Math.round(h * plan.info.scale)]);
      const page = pgm(plan.page);
      expect([page.w, page.h]).toEqual(plan.size);
      expect(plan.blocks.length).toBeGreaterThan(0);
      for (const b of plan.blocks) {
        expect(b.box.x0).toBeGreaterThanOrEqual(0); expect(b.box.y0).toBeGreaterThanOrEqual(0);
        expect(b.box.x1).toBeLessThanOrEqual(page.w); expect(b.box.y1).toBeLessThanOrEqual(page.h);
        expect(b.box.x1).toBeGreaterThan(b.box.x0); expect(b.box.y1).toBeGreaterThan(b.box.y0);
      }
    }
  });

  it('keeps text that touches the image edge whole, with at least a letter of white round it (Sebin 12-16, item 5)', async () => {
    // Rows of outlined letters, 14 px tall, the last row flush with the bottom edge and every row running to the right
    // edge; the first row starts at the left edge and touches the top. Then the same with the last row standing on a
    // 2 px line along the bottom edge (a card's edge): before the fix the line took that row with it.
    for (const edgeLine of [false, true]) {
    const w = 420, h = 98, LH = 14, px = new Uint8Array(w * h).fill(240), tops = [0, 28, 56, h - LH - (edgeLine ? 2 : 0)];
    if (edgeLine) for (let y = h - 2; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = 20;
    let drawn = 0, seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const y of tops) for (let x = y === 0 ? 0 : 6; x < w;) {
      const lw = Math.min(7 + Math.floor(rnd() * 4), w - x); if (lw < 6) break;
      for (let yy = y; yy < y + LH; yy++) for (let xx = x; xx < x + lw; xx++) if (yy < y + 2 || yy >= y + LH - 2 || xx < x + 2 || xx >= x + lw - 2) px[yy * w + xx] = 20;
      drawn++; x += lw + 3; if (rnd() < 0.2) x += 8;
    }
    const plan = await run<PlanOutput>({ op: 'plan', rgba: rgbaOf(px), w, h, photo: false });
    const page = pgm(plan.page), S = plan.info.scale;
    // Letters on the page: dark pieces; each must be its full height (a letter cut at an edge comes out shorter).
    const dark = new Uint8Array(page.w * page.h); for (let i = 0; i < dark.length; i++) dark[i] = page.d[i]! < 128 ? 1 : 0;
    const seen = new Int32Array(dark.length), hs: number[] = []; let x0 = page.w, y0 = page.h, x1 = 0, y1 = 0;
    for (let i = 0; i < dark.length; i++) if (dark[i] && !seen[i]) {
      const st = [i]; seen[i] = 1; let a = page.h, b = 0;
      while (st.length) { const p = st.pop()!, x = p % page.w, y = (p - x) / page.w; a = Math.min(a, y); b = Math.max(b, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const q of [p - 1, p + 1, p - page.w, p + page.w]) if (q >= 0 && q < dark.length && Math.abs((q % page.w) - x) <= 1 && dark[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
      hs.push(b - a + 1);
    }
    expect(hs.length).toBe(drawn);
    for (const v of hs) expect(v).toBeGreaterThanOrEqual(Math.floor((LH - 1) * S));
    const letter = Math.round(LH * S);
    expect(x0).toBeGreaterThanOrEqual(letter); expect(y0).toBeGreaterThanOrEqual(letter);
    expect(page.w - 1 - x1).toBeGreaterThanOrEqual(letter); expect(page.h - 1 - y1).toBeGreaterThanOrEqual(letter);
    }
  });

  it('cuts each crop from the page the boxes were measured on, not turned, flipped or transposed', async () => {
    const { w, h, px } = readGrey('columns.png');
    const plan = await run<PlanOutput>({ op: 'plan', rgba: rgbaOf(px), w, h, photo: false });
    const text = plan.blocks.filter(b => b.kind === 'text');
    const { crops } = await run<CropsOutput>({ op: 'crops', page: plan.page, layout: plan.layout, letter: plan.letter, blocks: text.map(b => ({ box: b.box })) });
    const page = pgm(plan.page), at = (x: number, y: number) => x >= 0 && y >= 0 && x < page.w && y < page.h && page.d[y * page.w + x]! < 128;
    // Ink within a pixel: the crop's own threshold takes in a stroke's grey edge.
    const dark = (x: number, y: number) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy)) return true; return false; };
    expect(crops.length).toBe(text.length);
    text.forEach((b, i) => {
      const c = crops[i]!.crop, img = pgm(c.pgm), [ox, oy] = c.origin;
      // Sized as the box (plus a 2 px margin and the white padding each side): a transposed crop would not fit.
      expect(Math.abs(img.w - (b.box.x1 - b.box.x0 + 4 + 2 * CROP_PAD))).toBeLessThanOrEqual(2);
      expect(Math.abs(img.h - (b.box.y1 - b.box.y0 + 4 + 2 * CROP_PAD))).toBeLessThanOrEqual(2);
      // Its ink sits on the page's ink at the crop's origin, and far less so on the page turned 180° within the crop.
      let ink = 0, same = 0, turned = 0;
      for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.d[y * img.w + x]! < 128) {
        ink++;
        if (dark(ox + x, oy + y)) same++;
        if (dark(ox + img.w - 1 - x, oy + img.h - 1 - y)) turned++;
      }
      expect(ink).toBeGreaterThan(100);
      expect(same / ink).toBeGreaterThan(0.95);
      expect(turned / ink).toBeLessThan(same / ink - 0.3);
    });
  });
});

describe('Whole-page reading order (OCR column fix)', () => {
  const word = (text: string, x0: number, y0: number, conf = 90) => ({ text, conf, x0, y0, x1: x0 + 10 * text.length, y1: y0 + 20 });
  const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

  it('splits a line Tesseract read across the gutter, and reads the left column before the right one', () => {
    const lines = [
      { block: 0, para: 0, words: [word('left', 10, 10), word('right', 300, 10)] },
      { block: 0, para: 0, words: [word('two', 10, 40), word('four', 300, 40)] },
    ];
    const blocks = [{ kind: 'text' as const, box: box(0, 0, 200, 80) }, { kind: 'text' as const, box: box(250, 0, 500, 80) }];
    expect(inPlanOrder(lines, blocks).map(l => l.words.map(w => w.text).join(' '))).toEqual(['left', 'two', 'right', 'four']);
  });

  it('puts one marker for a QR code or a photo, and drops what Tesseract read inside it', () => {
    const lines = [{ block: 0, para: 0, words: [word('Name', 10, 10), word('#%&', 300, 10)] }];
    const blocks = [{ kind: 'text' as const, box: box(0, 0, 200, 40) }, { kind: 'qr' as const, box: box(250, 0, 400, 150) }, { kind: 'photo' as const, box: box(0, 200, 150, 400) }];
    expect(inPlanOrder(lines, blocks).map(l => l.words.map(w => w.text).join(' '))).toEqual(['Name', QR, PHOTO]);
  });

  it('never hides a line, even on a too-small page or in the other script (Sebin 12-16, spec change)', () => {
    const lines = [{ block: 0, para: 0, words: [word('INFO', 10, 10)] }, { block: 0, para: 0, words: [word('ਇਤਨਾ', 10, 40), word('टेलो', 60, 40)] }];
    const blocks = [{ kind: 'text' as const, script: 'latin' as const, box: box(0, 0, 300, 80) }];
    const text = (strict: boolean) => inPlanOrder(lines, blocks, strict).map(l => l.words.map(w => w.text).join(' '));
    expect(text(true)).toEqual(['INFO', 'ਇਤਨਾ टेलो']);
    expect(text(false)).toEqual(['INFO', 'ਇਤਨਾ टेलो']);
  });

  it('tells which lines hold the other script', () => {
    expect(offScript('टेलो ESYT', 'latin')).toBe(true);
    expect(offScript('INFORMATION 2453', 'latin')).toBe(false);
    expect(offScript('नाम Name', 'deva')).toBe(true);
    expect(offScript('नाम', 'deva')).toBe(false);
    expect(offScript('नाम Name', 'mixed')).toBe(false);
    expect(keepScript('Name\nटेलो', 'latin')).toBe('Name\nटेलो');
  });

  it('keeps low-confidence lines as read; output never holds [unreadable]', () => {
    const r = linesText([{ block: 0, para: 0, words: [{ ...word('Pavni', 0, 0), conf: 12 }, { ...word('Sethi', 60, 0), conf: 20 }] }]);
    expect(r.text).toBe('Pavni Sethi');
    expect(r.text).not.toContain(UNREADABLE);
  });

  it('notes ID numbers that fail the check digit and suggests a single likely fix, never replacing the text', () => {
    expect(idHints('4639 6541 5392')).toBe('4639 6541 5392');
    expect(idHints('A639 6541 5392')).toBe('A639 6541 5392 (may be 4639 6541 5392)');
    expect(idHints('No: 4630 6541 5392')).toMatch(/^No: 4630 6541 5392 \(check digit doesn't match; may be /);
    expect(idHints('DOB: 26/11/2007')).toBe('DOB: 26/11/2007');
    expect(idHints('Call 0123 4567 89')).toBe('Call 0123 4567 89');
    // A 16-digit card number is not an ID number: no note, and never split (chain 2, 12-16)
    expect(idHints('card number on file 4111 1111 1111 1111.')).toBe('card number on file 4111 1111 1111 1111.');
    expect(idHints('4111 1111 1111 1111 and 4639 6541 5392')).toBe('4111 1111 1111 1111 and 4639 6541 5392');
    expect(idHints('ID 4630 6541 5392 is mine')).toMatch(/^ID 4630 6541 5392 \(check digit/);
  });
});
