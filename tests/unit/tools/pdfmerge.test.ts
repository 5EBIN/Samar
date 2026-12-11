import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { pdfmerge } from '@/tools/pdfmerge/tool';
import { inFile, nodeCtx, samplePdf } from '../../helpers-tools';

describe('Merge PDF', () => {
  it('merges files in the given order', async () => {
    const a = await samplePdf('A', 2), b = await samplePdf('B', 3);
    const r = await pdfmerge.pipeline(nodeCtx, [a, b], {});
    expect(r.files).toHaveLength(1);
    expect(r.files[0]!.name).toBe('merged.pdf');
    const d = await PDFDocument.load(r.files[0]!.bytes);
    expect(d.getPageCount()).toBe(5);
    expect(r.message).toMatch(/^Merged 5 pages · /);
  });
  it('keeps the order the user chose', async () => {
    const mk = async (w: number) => { const d = await PDFDocument.create(); d.addPage([w, 500]); return inFile(`${w}.pdf`, await d.save(), 'application/pdf'); };
    const r = await pdfmerge.pipeline(nodeCtx, [await mk(300), await mk(400), await mk(200)], {});
    const d = await PDFDocument.load(r.files[0]!.bytes);
    expect(d.getPages().map(p => Math.round(p.getWidth()))).toEqual([300, 400, 200]);
  });
  it('needs two PDFs', async () => {
    await expect(pdfmerge.pipeline(nodeCtx, [await samplePdf('A', 1)], {})).rejects.toThrow('at least two');
  });
  it('refuses files that are not PDFs, and broken PDFs', async () => {
    const a = await samplePdf('A', 1);
    await expect(pdfmerge.pipeline(nodeCtx, [a, inFile('x.png', new Uint8Array([1, 2]), 'image/png')], {})).rejects.toThrow('not a supported file');
    await expect(pdfmerge.pipeline(nodeCtx, [a, inFile('bad.pdf', new TextEncoder().encode('not a pdf'), 'application/pdf')], {})).rejects.toThrow('not a PDF that can be read');
  });
  it('enforces the size limit before reading', async () => {
    const a = await samplePdf('A', 1);
    const huge = { ...a, name: 'big.pdf', size: 600 * 1048576 };
    await expect(pdfmerge.pipeline(nodeCtx, [a, huge], {})).rejects.toThrow('too large');
  });
});
