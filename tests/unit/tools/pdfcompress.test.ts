import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { pdfcompress, savedPercent } from '@/tools/pdfcompress/tool';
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
  it('lossless on an already compact file says so and suggests Strong mode', async () => {
    const f = await samplePdf('Small', 1);
    const big = inFile('small.pdf', f.bytes, 'application/pdf');
    big.size = 1; // pretend the input was tiny, so nothing is saved
    const r = await pdfcompress.pipeline(nodeCtx, [big], { mode: 'lossless' });
    expect(r.kind).toBe('warn');
    expect(r.message).toBe('This file is already compact; try Strong mode.');
  });
  it('strong renders each page at the chosen scale and quality and keeps page sizes', async () => {
    const seen: unknown[] = [];
    const f = await samplePdf('Scan', 2);
    const r = await pdfcompress.pipeline(fakeRenderCtx([[595, 842], [842, 595]], seen), [f], { mode: 'strong', quality: 40, scale: 2 });
    expect(seen[0]).toMatchObject({ op: 'render', scale: 2, type: 'image/jpeg', quality: 0.4, maxPages: 1000 });
    const out = await PDFDocument.load(r.files[0]!.bytes);
    expect(out.getPages().map(p => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[595, 842], [842, 595]]);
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
