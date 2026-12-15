import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import '../../helpers-pdfjs';
import { listImages } from '@/engines/pdf-lib/images';
import { fewColours, pdfcompress, savedPercent, targetSize } from '@/tools/pdfcompress/tool';
import { fakeCtx, inFile, nodeCtx, samplePdf } from '../../helpers-tools';

// Node has no canvas and does not load the jSquash wasm, so resample and MozJPEG are stood in for by sharp (same maths:
// a high-quality resize, then a MozJPEG encode). The browser chain test runs the real ones.
type Raw = { data: Uint8Array; width: number; height: number; channels: 1 | 3 };
const fakes = (encode?: (q: number, w: number, h: number) => Promise<Uint8Array>) => ({
  'canvas:resample': async (i: Record<string, unknown>) => {
    const r = i.raw as Raw | undefined, w = i.width as number, h = i.height as number;
    const s = r ? sharp(Buffer.from(r.data), { raw: { width: r.width, height: r.height, channels: r.channels } }) : sharp(Buffer.from(i.image as ArrayBuffer));
    return { bytes: new Uint8Array(await s.resize(w, h, { fit: 'fill' }).toColourspace('srgb').ensureAlpha().raw().toBuffer()), width: w, height: h, type: 'raw/rgba' };
  },
  'jsquash:encode': async (i: Record<string, unknown>) => {
    const w = i.width as number, h = i.height as number;
    if (encode) return { bytes: await encode(i.quality as number, w, h) };
    let s = sharp(Buffer.from(i.rgba as Uint8Array), { raw: { width: w, height: h, channels: 4 } }).removeAlpha();
    if (i.gray) s = s.greyscale();
    return { bytes: new Uint8Array(await s.jpeg({ quality: i.quality as number, mozjpeg: true }).toBuffer()) };
  },
});
/** A smooth photo-like picture (gradients and noise) of w × h, as RGB samples. */
function photo(w: number, h: number) {
  const d = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 3, n = ((x * 73856093) ^ (y * 19349663)) & 31;
    d[j] = (x * 255 / w + n) & 255; d[j + 1] = (y * 255 / h + n) & 255; d[j + 2] = ((x + y) * 128 / (w + h) + n) & 255;
  }
  return d;
}
/** One A4 page with a line of text and a w × h photo drawn at `pt` × `pt` points, as JPEG (quality 95) or as Flate (PNG). */
async function photoPdf(w: number, h: number, pt: number, kind: 'jpeg' | 'png', pixels = photo(w, h)) {
  const d = await PDFDocument.create(), p = d.addPage([595, 842]), font = await d.embedFont(StandardFonts.Helvetica);
  const raw = sharp(pixels, { raw: { width: w, height: h, channels: 3 } });
  const img = kind === 'jpeg' ? await d.embedJpg(await raw.jpeg({ quality: 95 }).toBuffer()) : await d.embedPng(await raw.png().toBuffer());
  p.drawText('Invoice 4471 total 1,234.56', { x: 40, y: 800, size: 14, font });
  p.drawImage(img, { x: 40, y: 400, width: pt, height: pt * h / w });
  return inFile('photo.pdf', await d.save(), 'application/pdf');
}
const textOf = async (bytes: Uint8Array) => (await nodeCtx.run('pdfjs', { op: 'text', pdf: bytes.slice().buffer })).text!;
const contentOf = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map(p => p.node.normalizedEntries().Contents?.toString());

describe('Compress PDF', () => {
  it('savedPercent never goes below 0', () => {
    expect(savedPercent(1000, 400)).toBe(60);
    expect(savedPercent(1000, 1500)).toBe(0);
  });
  it('targetSize: dpi at the drawn size, never upscaled, aspect kept', () => {
    expect(targetSize(2000, 1000, [288, 144], 150)).toEqual([600, 300]); // 4 × 2 inches at 150 dpi
    expect(targetSize(2000, 1000, [288, 144], 100)).toEqual([400, 200]);
    expect(targetSize(300, 300, [288, 288], 150)).toEqual([300, 300]); // already below 150 dpi: unchanged
    expect(targetSize(1000, 1000, [72, 144], 150)).toEqual([300, 300]); // stretched: the larger need wins, aspect kept
    expect(targetSize(5000, 10, [1, 1], 100)).toEqual([694, 1]); // the short side needs 1.4 px, so 13.9% of each side
  });
  it('fewColours counts up to the limit', () => {
    expect(fewColours(new Uint8Array([1, 2, 3, 1, 2, 3, 9, 9, 9]), 3)).toBe(true);
    expect(fewColours(new Uint8Array(photo(64, 64)), 3)).toBe(false);
    expect(fewColours(Uint8Array.from({ length: 300 }, (_, i) => i % 200), 1, 100)).toBe(false);
    expect(fewColours(Uint8Array.from({ length: 300 }, (_, i) => i % 200), 1, 256)).toBe(true);
  });
  it('lossless keeps every page and clears producer and creator', async () => {
    const d = await PDFDocument.create();
    d.setProducer('Big Producer'); d.setCreator('Some App');
    for (let i = 0; i < 3; i++) d.addPage([300 + i, 400]);
    const f = inFile('scan.pdf', await d.save({ useObjectStreams: false }), 'application/pdf');
    const r = await pdfcompress.pipeline(nodeCtx, [f], { mode: 'lossless' });
    expect(r.files[0]!.name).toBe('scan-compressed.pdf');
    const out = await PDFDocument.load(r.files[0]!.bytes, { updateMetadata: false });
    expect(out.getPageCount()).toBe(3);
    expect(out.getProducer() ?? '').toBe('');
    expect(out.getCreator() ?? '').toBe('');
    expect(r.stats).toMatchObject({ before: f.size, after: r.files[0]!.bytes.length });
    expect(['ok', 'warn']).toContain(r.kind);
  });
  it('never returns a bigger file: lossless keeps the original when nothing is saved (Sebin, 2026-12-13)', async () => {
    const f = await samplePdf('Small', 1);
    const big = inFile('small.pdf', f.bytes, 'application/pdf');
    big.size = 1; // pretend the input was tiny, so the result is larger
    const r = await pdfcompress.pipeline(nodeCtx, [big], { mode: 'lossless' });
    expect(r.kind).toBe('warn');
    expect(r.message).toBe('Already optimised: your original file is kept. Balanced or Strong may still shrink a PDF with photos or scans.');
    expect(r.files[0]!.name).toBe('small.pdf');
    expect(r.files[0]!.bytes).toEqual(new Uint8Array(big.bytes));
    expect(r.stats).toMatchObject({ before: 1, after: 1, saved: 0 });
  });
  it('never returns a bigger file: Strong keeps the original and says it is already optimised', async () => {
    const f = await photoPdf(400, 400, 288, 'jpeg');
    // Every re-encode comes back as noise far larger than the photo, so none is kept and the rebuilt file is not smaller.
    const noise = await sharp(Buffer.from(Uint8Array.from({ length: 600 * 600 * 3 }, (_, i) => (i * 2654435761) >>> 24)), { raw: { width: 600, height: 600, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
    const small = inFile('photo.pdf', f.bytes, 'application/pdf'); small.size = 100;
    const r = await pdfcompress.pipeline(fakeCtx(fakes(async () => new Uint8Array(noise))), [small], { mode: 'strong', quality: 90 });
    expect(r.stats!.tried!).toBeGreaterThan(small.size);
    expect(r.stats).toMatchObject({ before: 100, after: 100, saved: 0, images: 1, replaced: 0 });
    expect(r.kind).toBe('warn');
    expect(r.message).toMatch(/^Already optimised: Strong mode came out at [\d.]+ (B|KB|MB), not below the original [\d.]+ (B|KB|MB), so your original file is kept\.$/);
    expect(r.files[0]!.name).toBe(f.name);
    expect(r.files[0]!.bytes).toEqual(new Uint8Array(f.bytes));
  });
  it('balanced shrinks a 300 dpi photo to 150 dpi and leaves text and page content alone', async () => {
    const f = await photoPdf(1200, 900, 288, 'jpeg'); // drawn 4 inches wide: 300 dpi
    const seen: { op: string; width?: number; height?: number; quality?: number; format?: string }[] = [];
    const r = await pdfcompress.pipeline(fakeCtx(fakes(), seen), [f], { mode: 'balanced', quality: 70 });
    const out = r.files[0]!.bytes;
    expect(seen.filter(s => s.op === 'resample')).toMatchObject([{ width: 600, height: 450 }]);
    expect(seen.filter(s => s.op === 'encode')).toMatchObject([{ format: 'jpeg', quality: 70, width: 600, height: 450 }]);
    const img = listImages(await PDFDocument.load(out));
    expect(img).toMatchObject([{ width: 600, height: 450, kind: 'jpeg', gray: false }]);
    expect(out.length).toBeLessThan(f.size * 0.6);
    expect(r.message).toMatch(/^\d+% smaller\. 1 of 1 image made smaller; text and drawings unchanged\.$/);
    expect(await textOf(out)).toContain('Invoice 4471 total 1,234.56');
    const page = (await PDFDocument.load(out)).getPage(0);
    expect([page.getWidth(), page.getHeight()]).toEqual([595, 842]);
    expect((await contentOf(out)).length).toBe((await contentOf(new Uint8Array(f.bytes))).length);
  });
  it('strong goes to 100 dpi and turns a Flate photo into a JPEG', async () => {
    const f = await photoPdf(1200, 1200, 288, 'png');
    const seen: { op: string; width?: number; raw?: unknown }[] = [];
    const r = await pdfcompress.pipeline(fakeCtx(fakes(), seen), [f], { mode: 'strong', quality: 60 });
    expect(seen.find(s => s.op === 'resample')).toMatchObject({ width: 400, raw: { width: 1200, height: 1200, channels: 3 } });
    expect(listImages(await PDFDocument.load(r.files[0]!.bytes))).toMatchObject([{ width: 400, height: 400, kind: 'jpeg' }]);
    expect(r.stats).toMatchObject({ images: 1, replaced: 1 });
  });
  it('leaves a logo or chart with few colours alone', async () => {
    const px = Buffer.alloc(800 * 800 * 3); for (let i = 0; i < px.length; i += 3) px[i] = (i / 3) % 800 < 400 ? 200 : 20;
    const f = await photoPdf(800, 800, 144, 'png', px);
    const seen: { op: string }[] = [];
    const r = await pdfcompress.pipeline(fakeCtx(fakes(), seen), [f], { mode: 'strong', quality: 60 });
    expect(seen.some(s => s.op === 'resample' || s.op === 'encode')).toBe(false);
    expect(listImages(await PDFDocument.load(r.files[0]!.bytes))).toMatchObject([{ width: 800, kind: 'raw' }]);
    expect(r.stats).toMatchObject({ images: 1, replaced: 0 });
  });
  it('keeps an image whose re-encode is not clearly smaller', async () => {
    const f = await photoPdf(200, 200, 288, 'jpeg'); // 50 dpi: no downsampling, and the photo is already small
    const r = await pdfcompress.pipeline(fakeCtx(fakes(async (q, w, h) => new Uint8Array(await sharp(photo(w, h), { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 100 }).toBuffer()))), [f], { mode: 'balanced', quality: 70 });
    expect(r.stats).toMatchObject({ images: 1, replaced: 0 });
    expect(listImages(await PDFDocument.load(r.files[0]!.bytes))[0]).toMatchObject({ width: 200, height: 200 });
  });
  it('validates options with zod', async () => {
    const f = await samplePdf('A', 1);
    for (const bad of [{ mode: 'strong', quality: 10 }, { mode: 'strong', quality: 60, scale: 2 }, { mode: 'balanced' }, { mode: 'balanced', quality: 95 }, { mode: 'fast' }, { mode: 'lossless', quality: 60 }])
      await expect(pdfcompress.pipeline(nodeCtx, [f], bad as never)).rejects.toThrow();
  });
  it('refuses a file that is not a PDF', async () => {
    await expect(pdfcompress.pipeline(nodeCtx, [inFile('a.pdf', new TextEncoder().encode('nope'), 'application/pdf')], { mode: 'lossless' })).rejects.toThrow('not a PDF');
    await expect(pdfcompress.pipeline(nodeCtx, [inFile('a.txt', new Uint8Array(3), 'text/plain')], { mode: 'lossless' })).rejects.toThrow('not a supported file');
  });
});
