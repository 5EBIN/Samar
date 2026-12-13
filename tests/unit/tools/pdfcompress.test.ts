import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { pdfcompress, savedPercent } from '@/tools/pdfcompress/tool';
import type { Ctx } from '@/tools/types';
import { fakeRenderCtx, inFile, nodeCtx, samplePdf } from '../../helpers-tools';

describe('Compress PDF', () => {
  it('savedPercent never goes below 0', () => {
    expect(savedPercent(1000, 400)).toBe(60);
    expect(savedPercent(1000, 1500)).toBe(0);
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
    expect(r.message).toBe('Already optimised: your original file is kept. Strong mode may still shrink a scanned PDF.');
    expect(r.files[0]!.name).toBe('small.pdf');
    expect(r.files[0]!.bytes).toEqual(new Uint8Array(big.bytes));
    expect(r.stats).toMatchObject({ before: 1, after: 1, saved: 0 });
  });
  it('never returns a bigger file: Strong keeps the original and says it is already optimised', async () => {
    const f = await samplePdf('Tiny', 2);
    // Each page renders to a noisy 900×900 JPEG, far larger than the two-page text PDF.
    const noise = Buffer.alloc(900 * 900 * 3); for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
    const jpg = new Uint8Array(await sharp(noise, { raw: { width: 900, height: 900, channels: 3 } }).jpeg({ quality: 90 }).toBuffer());
    const ctx: Ctx = { run: (async (id: string, input: { op: string }, p?: (n: number) => void) => id === 'pdfjs' && input.op === 'render'
      ? { numPages: 2, pages: [1, 2].map(n => ({ n, bytes: jpg.slice(), width: 900, height: 900, ptWidth: 595, ptHeight: 842 })) }
      : nodeCtx.run(id as never, input as never, p)) as Ctx['run'] };
    const r = await pdfcompress.pipeline(ctx, [f], { mode: 'strong', quality: 90, scale: 2 });
    const tried = r.stats!.tried!;
    expect(tried).toBeGreaterThan(f.size);
    expect(r.kind).toBe('warn');
    expect(r.message).toMatch(/^Already optimised: Strong mode came out at [\d.]+ (B|KB|MB), not below the original [\d.]+ (B|KB|MB), so your original file is kept\.$/);
    expect(r.files[0]!.name).toBe(f.name);
    expect(r.files[0]!.bytes).toEqual(new Uint8Array(f.bytes));
    expect(r.stats).toMatchObject({ before: f.size, after: f.size, saved: 0 });
    expect(r.files[0]!.bytes.length).toBe(f.size);
  });
  it('strong renders each page at the chosen scale and quality and keeps page sizes', async () => {
    const seen: unknown[] = [];
    const f = await samplePdf('Scan', 2);
    const r = await pdfcompress.pipeline(fakeRenderCtx([[595, 842], [842, 595]], seen), [f], { mode: 'strong', quality: 40, scale: 2 });
    expect(seen[0]).toMatchObject({ op: 'render', scale: 2, type: 'image/jpeg', quality: 0.4, maxPages: 1000 });
    const out = await PDFDocument.load(r.files[0]!.bytes);
    expect(out.getPages().map(p => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[595, 842], [842, 595]]);
    expect(r.files[0]!.bytes.length).toBeLessThan(f.size);
  });
  it('validates options with zod', async () => {
    const f = await samplePdf('A', 1);
    for (const bad of [{ mode: 'strong', quality: 10, scale: 1 }, { mode: 'strong', quality: 60, scale: 3 }, { mode: 'fast' }, { mode: 'lossless', quality: 60 }])
      await expect(pdfcompress.pipeline(nodeCtx, [f], bad as never)).rejects.toThrow();
  });
  it('refuses a file that is not a PDF', async () => {
    await expect(pdfcompress.pipeline(nodeCtx, [inFile('a.pdf', new TextEncoder().encode('nope'), 'application/pdf')], { mode: 'lossless' })).rejects.toThrow('not a PDF');
    await expect(pdfcompress.pipeline(nodeCtx, [inFile('a.txt', new Uint8Array(3), 'text/plain')], { mode: 'lossless' })).rejects.toThrow('not a supported file');
  });
});
