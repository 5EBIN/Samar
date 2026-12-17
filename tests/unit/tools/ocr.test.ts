// OCR with the real Tesseract engine (tesseract.js 7.0.0 in Node, the patched worker) on fixture images:
// English, Arabic, Hindi, a scan fed in sideways, and a blank page. Node has no canvas, so the canvas
// operations (re-encode, quarter turns) are done here on the grey PNGs that tests/fixtures/ocr/make.py writes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import lock from '@/models.lock.json';
import { checkedData, closeTesseract, configureTesseract, langKey, tesseract, type Lang } from '@/engines/tesseract';
import { INTEGRITY_FAILED, LOAD_FAILED } from '@/engines/types';
import { DEFAULTS, ocr, Options, RETRY_BELOW, TABLE_NOTE, TOO_SMALL } from '@/tools/ocr/tool';
import { NO_CDN, patchedNodeWorker, patchTesseract } from '../../../scripts/tesseract-patch.mjs';
import { fakeCtx, inFile } from '../../helpers-tools';

const root = path.resolve(import.meta.dirname, '../../..');
const FIX = path.join(root, 'tests/fixtures/ocr');
const DATA = path.join(root, 'public/models/v1/tesseract/4.0.0_best_int');
const fixture = (n: string) => new Uint8Array(fs.readFileSync(path.join(FIX, n)));
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
const useRealData = () => configureTesseract({
  workerPath: patchedNodeWorker(root),
  fetchData: async (l: Lang) => new Uint8Array(fs.readFileSync(path.join(DATA, `${l}.traineddata`))),
});

/** Reads an 8-bit grey PNG (colour type 0, no interlace), as make.py writes them. */
function readGrey(png: Uint8Array) {
  const b = Buffer.from(png), w = b.readUInt32BE(16), h = b.readUInt32BE(20);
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
function writeGrey(w: number, h: number, px: Uint8Array) {
  const crc = (d: Buffer) => { let c = ~0; for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8;
  const raw = Buffer.alloc(h * (w + 1));
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
/** Quarter turns clockwise, like the canvas engine's encode with turn. */
function turnPng(png: Uint8Array, turn: number) {
  let { w, h, px } = readGrey(png);
  for (let k = 0; k < turn; k++) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + (h - 1 - y)] = px[y * w + x]!;
    px = out; [w, h] = [h, w];
  }
  return writeGrey(w, h, px);
}
const encode = (i: Record<string, unknown>) => {
  const png = new Uint8Array(i.image as ArrayBuffer), turn = Number(i.turn ?? 0);
  return { bytes: turn ? turnPng(png, turn) : png, width: 0, height: 0, type: 'image/png' };
};
/** The canvas engine's 'pixels' op on the grey fixtures: RGBA, never enlarged. */
const pixels = (i: Record<string, unknown>) => {
  const { w, h, px } = readGrey(new Uint8Array(i.image as ArrayBuffer)), out = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) { out[k * 4] = out[k * 4 + 1] = out[k * 4 + 2] = px[k]!; out[k * 4 + 3] = 255; }
  return { bytes: out, width: w, height: h, type: 'raw/rgba' };
};
const run = (name: string, langs: Lang[], seen: unknown[] = []) =>
  ocr.pipeline(fakeCtx({ 'canvas:encode': encode, 'canvas:pixels': pixels }, seen), [inFile(name, fixture(name), 'image/png')], { ...DEFAULTS, langs });
const text = async (r: Awaited<ReturnType<typeof run>>) => new TextDecoder().decode(r.files[0]!.bytes);

describe('OCR with Tesseract (real engine, Node)', () => {
  beforeAll(useRealData);
  afterAll(closeTesseract);

  it('reads English', async () => {
    const r = await run('english.png', ['eng']);
    const t = await text(r);
    for (const w of ['INVOICE 1042', '08 December 2026', 'AED 1,250.00', 'Thank you for your business']) expect(t).toContain(w);
    expect(r.files[0]!.name).toBe('english-text.txt');
    expect(r.kind).toBe('ok');
    expect(r.stats).toMatchObject({ pages: 1, turned: 0 });
    expect(r.stats!.confidence).toBeGreaterThanOrEqual(85);
    expect(r.message).toBe(`Read ${r.stats!.words} words.`);
  });

  it('returns blocks, paragraphs and word confidences on request (for search over scans)', async () => {
    const r = await tesseract.run({ op: 'recognize', image: fixture('english.png'), langs: ['eng'], detail: true }, {});
    expect(r.blocks!.length).toBeGreaterThan(0);
    const paras = r.blocks!.flatMap(b => b.paras);
    expect(paras.map(p => p.text).join(' ')).toContain('INVOICE 1042');
    for (const p of paras) { expect(p.conf.length).toBe(p.text.split(' ').length); for (const c of p.conf) expect(c).toBeGreaterThanOrEqual(0); }
    expect((await tesseract.run({ op: 'recognize', image: fixture('english.png'), langs: ['eng'] }, {})).blocks).toBeUndefined();
  });

  it('reads two columns one after the other, not across (page segmentation mode 3, group 10)', async () => {
    const t = (await text(await run('columns.png', ['eng']))).replace(/\s+/g, ' ');
    expect(t).toContain('Opening hours Monday to Friday from nine to five. Closed on Sundays.');
    expect(t).toContain('Parking is free behind the building for two hours. Ask at reception.');
    expect(t.indexOf('Closed on Sundays')).toBeLessThan(t.indexOf('Parking is free'));
  });

  it('keeps a ruled table as rows of tab-separated cells and flags the page', async () => {
    const r = await run('table.png', ['eng']);
    const t = await text(r);
    for (const row of ['Item\tQty\tPrice', 'Coffee beans\t2\t45.00', 'Milk\t6\t12.50', 'Sugar\t1\t8.25', 'Cups\t50\t30.00']) expect(t).toContain(row);
    expect(t).toContain('Order summary');
    expect(r.kind).toBe('warn');
    expect(r.message).toContain(TABLE_NOTE);
    expect(r.stats).toMatchObject({ tables: 1 });
  });

  it('flags no table on a page of plain text', async () => {
    for (const f of ['english.png', 'columns.png', 'photo.png']) {
      const r = await run(f, ['eng']);
      expect(r.message).not.toContain(TABLE_NOTE);
      expect(r.stats).toMatchObject({ tables: 0 });
    }
  });

  it('cleans up a photo (tilted, unevenly lit, grainy) and reads it; without the clean-up it reads worse', async () => {
    const lines = ['INVOICE 1042', '08 December 2026', 'AED 1,250.00', 'Thank you for your business'];
    const found = (t: string) => lines.filter(l => t.includes(l)).length;
    const on = await text(await run('photo.png', ['eng']));
    const r = await ocr.pipeline(fakeCtx({ 'canvas:encode': encode, 'canvas:pixels': pixels }), [inFile('photo.png', fixture('photo.png'), 'image/png')], { ...DEFAULTS, langs: ['eng'], cleanup: 'off' });
    const off = r.files[0] ? await text(r) : ''; // no file: nothing was read at all
    expect(found(on)).toBe(4);
    expect(found(on)).toBeGreaterThanOrEqual(found(off));
  });

  it('says when an image is too small to read well (round 13 part C)', async () => {
    // english.png shrunk 8 times (every 8th pixel): letters about 3 px tall, under 12 px even enlarged three times.
    const { w, h, px } = readGrey(fixture('english.png')), k = 8, W = Math.floor(w / k), H = Math.floor(h / k), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = px[y * k * w + x * k]!;
    const r = await ocr.pipeline(fakeCtx({ 'canvas:encode': encode, 'canvas:pixels': pixels }), [inFile('tiny.png', writeGrey(W, H, out), 'image/png')], { ...DEFAULTS, langs: ['eng'] });
    expect(r.kind).toBe('warn');
    expect(r.message).toContain(TOO_SMALL);
    expect(r.stats).toMatchObject({ small: 1 });
    // Pages read well elsewhere in this file carry no such message (english.png: 'Read N words.' exactly).
  });

  it('reads Arabic, right to left', async () => {
    const t = await text(await run('arabic.png', ['ara']));
    for (const w of ['فاتورة', 'رقم', 'المبلغ', 'المستحق', 'ومئتان', 'وخمسون', 'درهم', 'شكرا', 'لتعاملكم', 'معنا']) expect(t).toContain(w);
    // Lines keep their order and each line reads right to left (first word first).
    expect(t.indexOf('فاتورة')).toBeLessThan(t.indexOf('المبلغ'));
    expect(t.indexOf('المبلغ')).toBeLessThan(t.indexOf('درهم'));
  });

  it('reads Hindi (Devanagari)', async () => {
    const t = await text(await run('hindi.png', ['hin']));
    for (const w of ['नमस्ते', 'दुनिया', 'कुल', 'राशि', 'एक', 'रुपये']) expect(t).toContain(w);
  });

  it('reads a scan fed in sideways by trying it turned', async () => {
    const seen: unknown[] = [];
    const r = await run('rotated-scan.png', ['eng'], seen);
    const t = await text(r);
    for (const w of ['INVOICE 1042', 'December 2026', '1,250.00', 'Thank you for your business']) expect(t).toContain(w);
    expect(r.stats).toMatchObject({ turned: 1 });
    expect(r.stats!.confidence).toBeGreaterThanOrEqual(80);
    expect(r.message).toContain('The page was sideways or upside down, so it was read turned.');
    // First read upright, then a quarter turn, which is good enough to stop.
    // Encodes only: the clean-up's pixel reads (one per read) are recorded in `seen` too.
    expect(seen.filter(s => (s as { op: string }).op === 'encode').map(s => (s as { turn?: number }).turn ?? 0)).toEqual([0, 1]);
  });

  it('finds no text on a blank page, after trying every turn', async () => {
    const seen: unknown[] = [];
    const r = await run('blank.png', ['eng'], seen);
    expect(r.files).toEqual([]);
    expect(r.kind).toBe('warn');
    expect(r.message).toBe('No text found. Try a sharper photo, or check the language.');
    expect(r.stats).toMatchObject({ words: 0, confidence: 0, turned: 0 });
    expect(seen.filter(s => (s as { op: string }).op === 'encode').map(s => (s as { turn?: number }).turn ?? 0)).toEqual([0, 1, 3, 2]);
  });

  it('reads with two languages at once', async () => {
    const t = await text(await run('english.png', ['eng', 'ara']));
    expect(t).toContain('INVOICE 1042');
  });

  it('reads each page of a scanned PDF and marks the pages', async () => {
    const ctx = fakeCtx({
      'pdfjs:render': () => ({ numPages: 3, pages: [fixture('english.png'), fixture('blank.png')].map((bytes, i) => ({ n: i + 1, bytes, width: 1, height: 1, ptWidth: 1, ptHeight: 1 })) }),
      'canvas:encode': encode, 'canvas:pixels': pixels, // the router plans PDF pages too (Sebin 12-17)
    });
    const r = await ocr.pipeline(ctx, [inFile('scan.pdf', new Uint8Array([37, 80, 68, 70]), 'application/pdf')], { ...DEFAULTS, langs: ['eng'], maxPages: 2 });
    const t = await text(r);
    expect(t.startsWith('--- Page 1 ---\n\nINVOICE 1042')).toBe(true);
    expect(t).toContain('--- Page 2 ---\n\n(no text found)');
    expect(r.stats).toMatchObject({ pages: 2 });
    expect(r.message).toContain('from 2 pages.');
    expect(r.message).toContain('Only the first 2 of 3 pages were read.');
    expect(r.kind).toBe('warn');
  });

  it('stops when asked, and the next run starts a fresh worker', async () => {
    const ac = new AbortController();
    const p = tesseract.run({ op: 'recognize', image: fixture('english.png'), langs: ['eng'] }, {}, ac.signal);
    ac.abort();
    await expect(p).rejects.toThrow('Stopped');
    const r = await tesseract.run({ op: 'recognize', image: fixture('english.png'), langs: ['eng'] }, {});
    expect(r.text).toContain('INVOICE');
  });

  it('reads several images at once on the worker pool (Sebin 12-16), each with its own text, as one at a time does', async () => {
    const one = (f: string, langs: Lang[]) => tesseract.run({ op: 'recognize', image: fixture(f), langs }, {});
    const alone = [(await one('english.png', ['eng'])).text, (await one('hindi.png', ['hin'])).text];
    const [en, hi, en2] = await Promise.all([one('english.png', ['eng']), one('hindi.png', ['hin']), one('english.png', ['eng'])]);
    expect(en.text).toBe(alone[0]); expect(en2.text).toBe(alone[0]); expect(hi.text).toBe(alone[1]);
    expect(en.text).toContain('INVOICE 1042'); expect(hi.text).toContain('नमस्ते');
    // Leaving the tool ends every worker; the next read starts afresh.
    await closeTesseract();
    expect((await one('english.png', ['eng'])).text).toBe(alone[0]);
  });
});

describe('OCR language data integrity', () => {
  afterAll(async () => { await closeTesseract(); useRealData(); });

  it('serves exactly the locked files', () => {
    expect(fs.readdirSync(DATA).sort()).toEqual(Object.keys(lock.tesseract.files).sort());
    for (const [f, h] of Object.entries(lock.tesseract.files)) expect(sha(new Uint8Array(fs.readFileSync(path.join(DATA, f)))), f).toBe(h);
    expect(lock.tesseract.license).toBe('apache-2.0');
    expect(lock.tesseract.path).toBe('/models/v1/tesseract/4.0.0_best_int/');
  });

  it('refuses language data whose sha256 does not match, and runs no OCR', async () => {
    configureTesseract({ workerPath: patchedNodeWorker(root), fetchData: async l => { const b = new Uint8Array(fs.readFileSync(path.join(DATA, `${l}.traineddata`))); b[1000] = b[1000]! ^ 1; return b; } });
    await expect(checkedData('eng')).rejects.toThrow(INTEGRITY_FAILED);
    await expect(tesseract.run({ op: 'recognize', image: fixture('english.png'), langs: ['eng'] }, {})).rejects.toThrow(INTEGRITY_FAILED);
  });

  it('turns a failed download into the plain load message', async () => {
    configureTesseract({ fetchData: async () => { throw new Error('offline'); } });
    await expect(checkedData('hin')).rejects.toThrow(LOAD_FAILED);
    await expect(checkedData('hin')).rejects.not.toThrow(INTEGRITY_FAILED);
  });
});

describe('OCR options and engine input', () => {
  it('accepts known languages once each and at most 50 pages', () => {
    expect(Options.safeParse({ langs: ['eng', 'eng'], maxPages: 5 }).success).toBe(false);
    expect(Options.safeParse({ langs: ['fra'], maxPages: 5 }).success).toBe(false);
    expect(Options.safeParse({ langs: [], maxPages: 5 }).success).toBe(false);
    expect(Options.safeParse({ langs: ['hin', 'eng'], maxPages: 51 }).success).toBe(false);
    expect(Options.safeParse({ langs: ['hin', 'eng'], maxPages: 50, cleanup: 'auto' }).success).toBe(true);
    expect(Options.safeParse({ langs: ['hin', 'eng'], maxPages: 50 }).success).toBe(false);
    expect(Options.safeParse({ ...DEFAULTS, cleanup: 'always' }).success).toBe(false);
    expect(Options.safeParse({ ...DEFAULTS, extra: 1 }).success).toBe(false);
  });
  it('orders languages the same way every time, so one worker serves the same set', () => {
    expect(langKey(['hin', 'eng'])).toEqual(['eng', 'hin']);
    expect(() => langKey([])).toThrow('Choose at least one language.');
    expect(() => langKey(['eng', 'xx' as Lang])).toThrow('Choose at least one language.');
  });
  it('refuses an empty image before starting anything', async () => {
    await expect(tesseract.run({ op: 'recognize', image: new Uint8Array(0), langs: ['eng'] }, {})).rejects.toThrow('Could not read that image.');
  });
  it('retries only a poor first read', () => { expect(RETRY_BELOW).toBe(60); });
  it('accepts images and PDFs only', async () => {
    await expect(ocr.pipeline(fakeCtx({}), [inFile('a.txt', new Uint8Array([1]), 'text/plain')], DEFAULTS)).rejects.toThrow('a.txt is not a supported file.');
  });
});

describe('tesseract.js worker patch', () => {
  it('fixes the language string in both workers, and fails loudly if the code changes', () => {
    const built = fs.readFileSync(path.join(root, 'public/vendor/tesseract.js/7.0.0/worker.min.js'), 'utf8');
    expect(built).toContain('return"string"==typeof t?t:t.code}');
    expect(built).not.toContain('return"string"==typeof t?t:t.data}');
    expect(fs.readFileSync(path.join(path.dirname(patchedNodeWorker(root)), '../index.js'), 'utf8')).toContain("((typeof l === 'string') ? l : l.code)");
    expect(() => patchTesseract('nothing to patch', 'worker.min.js')).toThrow('found it 0 times');
    expect(() => patchTesseract('"https://cdn.jsdelivr.net/npm/x'.repeat(2), 'tesseract.esm.min.js')).toThrow('found it 2 times');
  });
  it('leaves no CDN address, dynamic code or source map in the vendored files', () => {
    for (const f of ['worker.min.js', 'tesseract.esm.min.js']) {
      const t = fs.readFileSync(path.join(root, 'public/vendor/tesseract.js/7.0.0', f), 'utf8');
      expect(t, f).not.toMatch(/https?:\/\/(?!www\.apache\.org|github\.com)[a-z]/i);
      expect(t, f).not.toMatch(/new Function|\beval\(/);
      expect(t, f).not.toContain('sourceMappingURL');
      expect(t, f).toContain(NO_CDN);
    }
  });
  it('vendors a worker entry that allows only the pinned tesseract scripts', () => {
    const shim = fs.readFileSync(path.join(root, 'public/vendor/tesseract.js/7.0.0/localkit-worker.js'), 'utf8');
    expect(shim).not.toMatch(/__VERSION__|__CORE__/);
    const ok = new RegExp(shim.match(/var OK = \/(.*)\/;/)![1]!);
    expect(ok.test('/vendor/tesseract.js/7.0.0/worker.min.js')).toBe(true);
    expect(ok.test('/vendor/tesseract.js-core/7.0.0/tesseract-core-simd-lstm.wasm.js')).toBe(true);
    expect(ok.test('/vendor/tesseract.js-core/7.0.0/tesseract-core-simd.wasm.js')).toBe(false);
    expect(ok.test('/vendor/tesseract.js/7.0.1/worker.min.js')).toBe(false);
    expect(ok.test('/legacy/legacy-runtime.js')).toBe(false);
  });
  it('loads tesseract.js from /vendor only when OCR runs, so other pages do not load it', () => {
    const src = fs.readFileSync(path.join(root, 'engines/tesseract/index.ts'), 'utf8');
    expect(src).not.toMatch(/^import[^\n]*from 'tesseract\.js'/m);
    expect(src).toContain("await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/tesseract.js/7.0.0/tesseract.esm.min.js')");
  });
});
