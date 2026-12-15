import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import sharp from 'sharp';
import { imageUses, listImages, replaceImage, scanContent, unpredict } from '@/engines/pdf-lib/images';
import { deflateSync } from 'node:zlib';
import { GLUE_PATHS } from '@/engines/jsquash';
import assets from '@/lib/jsquash-assets.json';

const enc = (s: string) => new TextEncoder().encode(s);
const ops = (s: string) => { const out: string[] = []; scanContent(enc(s), (op, a) => out.push(`${op}(${a.map(x => x ?? '_').join(',')})`)); return out; };
const jpeg = async (w: number, h: number, gray = false) => new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: { r: 90, g: 140, b: 200 } } }).toColourspace(gray ? 'b-w' : 'srgb').jpeg().toBuffer());

describe('PDF content scanner (group 10 part 3.3)', () => {
  it('reads operators with numbers and names, and skips strings, dicts, arrays, comments and inline images', () => {
    expect(ops('q 200 0 0 100 50 60 cm /Im1 Do Q')).toEqual(['q()', 'cm(200,0,0,100,50,60)', 'Do(/Im1)', 'Q()']);
    expect(ops('BT (a \\) Do (nested (q)) ) Tj ET % 1 0 0 1 0 0 cm /X Do\n/P <</MCID 3 /S (x)>> BDC [1 (q) 2] TJ EMC'))
      .toEqual(['BT()', 'Tj(_)', 'ET()', 'BDC(/P,_)', 'TJ(_)', 'EMC()']);
    expect(ops('BI /W 2 /H 1 /CS /G /BPC 8 ID \x00Do q\x01 EI\nq 1 0 0 1 0 0 cm Q')).toEqual(['BI()', 'q()', 'cm(1,0,0,1,0,0)', 'Q()']);
    expect(ops('<48656c6c6f> Tj -.5 +3 Td')).toEqual(['Tj(_)', 'Td(-0.5,3)']);
  });
});

describe('Images in a PDF', () => {
  it('records the size an image is drawn at, through q/Q, cm and a scaled form', async () => {
    const d0 = await PDFDocument.create();
    const img = await d0.embedJpg(await jpeg(40, 20));
    d0.addPage([600, 800]).drawImage(img, { x: 10, y: 10, width: 200, height: 100 });
    const d = await PDFDocument.load(await d0.save()), p = d.getPage(0), id = img.ref.toString();
    // A form drawn at half size that draws the same image at 300 × 150 inside it: 150 × 75 on the page.
    const form = d.context.register(d.context.flateStream(enc(`q 300 0 0 150 0 0 cm /I Do Q`), {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 600], Matrix: [0.5, 0, 0, 0.5, 0, 0], Resources: { XObject: { I: img.ref } },
    }));
    p.node.setXObject(PDFName.of('F1'), form);
    const contents = d.context.lookup(p.node.get(PDFName.of('Contents')));
    const arr = contents instanceof PDFArray ? contents : d.context.obj([p.node.get(PDFName.of('Contents'))!]);
    arr.push(d.context.register(d.context.flateStream(enc('q /F1 Do Q'))));
    p.node.set(PDFName.of('Contents'), arr);
    const uses = imageUses(d).map(u => [u.ref.toString(), Math.round(u.w), Math.round(u.h)]);
    expect(uses).toEqual([[id, 200, 100], [id, 150, 75]]);
    expect(listImages(d)).toMatchObject([{ id, width: 40, height: 20, kind: 'jpeg', drawn: [200, 100] }]);
  });
  it('a form that draws itself is followed once, not forever', async () => {
    const d = await PDFDocument.create(), p = d.addPage([100, 100]);
    const ref = d.context.nextRef();
    d.context.assign(ref, d.context.flateStream(enc('/Self Do'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: { Self: ref } } }));
    p.node.setXObject(PDFName.of('Self'), ref);
    p.node.set(PDFName.of('Contents'), d.context.register(d.context.flateStream(enc('/Self Do'))));
    expect(imageUses(d)).toEqual([]);
  });
  it('lists only images it can safely re-encode', async () => {
    const d = await PDFDocument.create(), p = d.addPage([600, 800]);
    const ok = await d.embedJpg(await jpeg(30, 30));
    const png = await d.embedPng(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ff0000' } }).png().toBuffer());
    const mask = d.context.register(d.context.stream(new Uint8Array(4), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, ImageMask: true, BitsPerComponent: 1 }));
    const cmyk = d.context.register(d.context.stream(await jpeg(4, 4), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 4, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'DCTDecode' }));
    const decode = d.context.register(d.context.stream(await jpeg(4, 4), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 4, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Decode: [1, 0, 1, 0, 1, 0] }));
    const unused = await d.embedJpg(await jpeg(10, 10));
    for (const [n, r] of [['A', ok.ref], ['B', png.ref], ['C', mask], ['D', cmyk], ['E', decode]] as const) p.node.setXObject(PDFName.of(n), r);
    void unused;
    p.node.set(PDFName.of('Contents'), d.context.register(d.context.flateStream(enc('q 100 0 0 100 0 0 cm /A Do /B Do /C Do /D Do /E Do Q'))));
    await d.flush();
    const l = listImages(d);
    expect(l.map(i => [i.id, i.kind, i.gray])).toEqual([[ok.ref.toString(), 'jpeg', false], [png.ref.toString(), 'raw', false]]);
    expect(l[1]!.data.length).toBe(8 * 8 * 3);
    expect([...l[1]!.data.subarray(0, 3)]).toEqual([255, 0, 0]);
  });
  it('replaceImage keeps the soft mask and an ICC colour space, and sets the new size', async () => {
    const d = await PDFDocument.create(), p = d.addPage([600, 800]);
    const icc = d.context.register(d.context.stream(new Uint8Array(10), { N: 3 }));
    const smask = d.context.register(d.context.stream(new Uint8Array(64), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const ref = d.context.register(d.context.stream(await jpeg(64, 64), { Type: 'XObject', Subtype: 'Image', Width: 64, Height: 64, ColorSpace: ['ICCBased', icc], BitsPerComponent: 8, Filter: 'DCTDecode', SMask: smask }));
    p.node.setXObject(PDFName.of('X'), ref);
    p.node.set(PDFName.of('Contents'), d.context.register(d.context.flateStream(enc('q 64 0 0 64 0 0 cm /X Do Q'))));
    expect(listImages(d)).toMatchObject([{ width: 64, kind: 'jpeg', gray: false }]);
    const small = await jpeg(16, 16);
    expect(replaceImage(d, ref.toString(), small, 16, 16, false)).toBe(true);
    expect(replaceImage(d, 'not a ref', small, 16, 16, false)).toBe(false);
    const s = d.context.lookup(ref) as PDFRawStream;
    expect(s.contents).toEqual(small);
    expect((s.dict.get(PDFName.of('Width')) as PDFNumber).asNumber()).toBe(16);
    expect(s.dict.get(PDFName.of('SMask'))).toBe(smask);
    expect((s.dict.get(PDFName.of('ColorSpace')) as PDFArray).get(1)).toBe(icc);
    const out = await PDFDocument.load(await d.save({ useObjectStreams: true }));
    expect(listImages(out)).toMatchObject([{ width: 16, height: 16, kind: 'jpeg' }]);
    expect(out.context.lookup(PDFRef.of(smask.objectNumber, 0))).toBeTruthy();
  });
});

describe('jSquash assets', () => {
  it('the engine imports exactly the glue files that the vendor lock lists', () => {
    expect(GLUE_PATHS).toEqual(Object.fromEntries(Object.entries(assets).map(([k, v]) => [k, v.glue])));
    for (const v of Object.values(assets)) {
      expect(v.wasm.url).toMatch(/^\/models\/v1\/jsquash\/[a-z-]+-[\d.]+\/[a-z_]+\.wasm$/);
      expect(v.wasm.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(v.wasm.size).toBeGreaterThan(10_000);
    }
  });
});

describe('Flate predictors (Part 4: canvas.pdf images came out as edge noise)', () => {
  // An encoder written from the PNG spec, independent of unpredict: filter type t for every row.
  const paeth = (a: number, b: number, c: number) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  function pngPredict(px: Uint8Array, w: number, h: number, n: number, types: number[]) {
    const row = w * n, out = new Uint8Array(h * (row + 1));
    for (let y = 0; y < h; y++) {
      const t = types[y % types.length]!; out[y * (row + 1)] = t;
      for (let i = 0; i < row; i++) {
        const x = px[y * row + i]!, a = i >= n ? px[y * row + i - n]! : 0, b = y ? px[(y - 1) * row + i]! : 0, c = y && i >= n ? px[(y - 1) * row + i - n]! : 0;
        const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][t]!;
        out[y * (row + 1) + 1 + i] = (x - pred) & 255;
      }
    }
    return out;
  }
  const w = 13, h = 9, px = Uint8Array.from({ length: w * h * 3 }, (_, i) => (i * 37 + (i >> 3) * 11) & 255);
  it('undoes every PNG filter type, each row its own', () => {
    for (const types of [[0], [1], [2], [3], [4], [0, 1, 2, 3, 4]])
      expect([...unpredict(pngPredict(px, w, h, 3, types), { predictor: 15, colors: 3, bpc: 8, columns: w }, w, 3)!]).toEqual([...px]);
  });
  it('undoes the TIFF predictor and passes predictor 1 through', () => {
    const t = px.slice(); for (let y = 0; y < h; y++) for (let i = w * 3 - 1; i >= 3; i--) t[y * w * 3 + i] = (t[y * w * 3 + i]! - t[y * w * 3 + i - 3]!) & 255;
    expect([...unpredict(t, { predictor: 2, colors: 3, bpc: 8, columns: w }, w, 3)!]).toEqual([...px]);
    expect(unpredict(px, { predictor: 1, colors: 3, bpc: 8, columns: w }, w, 3)).toBe(px);
  });
  it('listImages reads a PNG-predicted Flate image as its real pixels', async () => {
    const d = await PDFDocument.create(), page = d.addPage([200, 200]);
    const raw = PDFRawStream.of(d.context.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
      Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 3, Columns: w } }), new Uint8Array(deflateSync(pngPredict(px, w, h, 3, [0, 1, 2, 3, 4]))));
    const ref = d.context.register(raw);
    page.node.setXObject(PDFName.of('Im'), ref);
    page.node.set(PDFName.of('Contents'), d.context.register(d.context.flateStream(enc('q 100 0 0 70 0 0 cm /Im Do Q'))));
    const l = listImages(await PDFDocument.load(await d.save()));
    expect(l).toHaveLength(1);
    expect([...l[0]!.data]).toEqual([...px]);
  });
  it('leaves the image alone when the parameters do not fit', () => {
    const d = pngPredict(px, w, h, 3, [1]);
    expect(unpredict(d, { predictor: 15, colors: 1, bpc: 8, columns: w }, w, 3)).toBeNull();
    expect(unpredict(d, { predictor: 15, colors: 3, bpc: 16, columns: w }, w, 3)).toBeNull();
    expect(unpredict(d, { predictor: 15, colors: 3, bpc: 8, columns: w + 1 }, w, 3)).toBeNull();
    expect(unpredict(d, { predictor: 7, colors: 3, bpc: 8, columns: w }, w, 3)).toBeNull();
    const bad = d.slice(); bad[0] = 9; expect(unpredict(bad, { predictor: 15, colors: 3, bpc: 8, columns: w }, w, 3)).toBeNull();
  });
});
