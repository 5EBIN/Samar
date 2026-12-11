import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { parseRange, pdfsplit } from '@/tools/pdfsplit/tool';
import { inFile, nodeCtx, samplePdf } from '../../helpers-tools';

describe('parseRange (same rules as the demo)', () => {
  it.each([
    ['1-3, 5', 10, [0, 1, 2, 4]],
    ['5-3', 10, [2, 3, 4]],
    ['2, 2, 1-2', 10, [1, 0]],
    ['8-12', 10, [7, 8, 9]],
    ['0, 11, x, 3', 10, [2]],
    ['', 10, []],
    [' 4 - 4 ', 10, [3]],
  ] as const)('%s of %i pages', (s, n, want) => expect(parseRange(s, n)).toEqual(want));
});

describe('Split or extract pages', () => {
  it('extracts the chosen pages in the order written', async () => {
    const d = await PDFDocument.create();
    for (const w of [100, 200, 300, 400, 500]) d.addPage([w, 600]);
    const f = inFile('report.pdf', await d.save(), 'application/pdf');
    const r = await pdfsplit.pipeline(nodeCtx, [f], { pages: '4, 1-2' });
    expect(r.files[0]!.name).toBe('report-pages.pdf');
    const out = await PDFDocument.load(r.files[0]!.bytes);
    expect(out.getPages().map(p => Math.round(p.getWidth()))).toEqual([400, 100, 200]);
    expect(r.message).toMatch(/^3 pages · /);
  });
  it('refuses a range with no pages in the file', async () => {
    await expect(pdfsplit.pipeline(nodeCtx, [await samplePdf('A', 2)], { pages: '7-9' })).rejects.toThrow('Choose pages');
  });
  it('validates options with zod', async () => {
    await expect(pdfsplit.pipeline(nodeCtx, [await samplePdf('A', 2)], { pages: 'x'.repeat(3000) })).rejects.toThrow();
    expect(() => pdfsplit.optionsSchema.parse({ pages: '1', extra: 1 })).toThrow();
  });
  it('takes one file only', async () => {
    await expect(pdfsplit.pipeline(nodeCtx, [await samplePdf('A', 1), await samplePdf('B', 1)], { pages: '1' })).rejects.toThrow('At most 1');
  });
});
