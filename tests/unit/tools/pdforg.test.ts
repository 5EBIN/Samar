import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { initPages, move, pdforg, reset, rotate, toggle } from '@/tools/pdforg/tool';
import { inFile, nodeCtx, samplePdf } from '../../helpers-tools';

async function widths(...ws: number[]) {
  const d = await PDFDocument.create();
  for (const w of ws) d.addPage([w, 600]);
  return inFile('doc.pdf', await d.save(), 'application/pdf');
}

describe('page-list edits (same as the demo)', () => {
  it('move, rotate, delete and reset', () => {
    let p = initPages(3);
    p = move(p, 0, 1);
    expect(p.map(x => x.n)).toEqual([2, 1, 3]);
    expect(move(p, 0, -1)).toBe(p);
    expect(move(p, 2, 1)).toBe(p);
    p = rotate(rotate(rotate(rotate(rotate(p, 1), 1), 1), 1), 1);
    expect(p[1]!.rot).toBe(90);
    p = toggle(p, 2);
    expect(p[2]!.del).toBe(true);
    expect(reset(p)).toEqual(initPages(3));
  });
});

describe('Organize PDF pages', () => {
  it('reorders, rotates and deletes', async () => {
    const f = await widths(100, 200, 300, 400);
    const r = await pdforg.pipeline(nodeCtx, [f], { perSheet: 1, pages: [{ n: 3, rot: 90, del: false }, { n: 1, rot: 0, del: false }, { n: 2, rot: 0, del: true }, { n: 4, rot: 270, del: false }] });
    const out = await PDFDocument.load(r.files[0]!.bytes);
    expect(out.getPages().map(p => [Math.round(p.getWidth()), p.getRotation().angle])).toEqual([[300, 90], [100, 0], [400, 270]]);
    expect(r.files[0]!.name).toBe('doc-organized.pdf');
    expect(r.message).toMatch(/^3 pages · /);
  });
  it('adds to a page rotation that is already set', async () => {
    const d = await PDFDocument.create();
    d.addPage([100, 600]).setRotation({ type: 'degrees', angle: 270 } as never);
    const r = await pdforg.pipeline(nodeCtx, [inFile('r.pdf', await d.save(), 'application/pdf')], { perSheet: 1, pages: [{ n: 1, rot: 180, del: false }] });
    expect((await PDFDocument.load(r.files[0]!.bytes)).getPage(0).getRotation().angle).toBe(90);
  });
  it('puts 2 pages on a landscape A4 sheet and 4 on a portrait one', async () => {
    const f = await samplePdf('Handout', 5);
    const pages = initPages(5);
    const two = await PDFDocument.load((await pdforg.pipeline(nodeCtx, [f], { perSheet: 2, pages })).files[0]!.bytes);
    expect(two.getPageCount()).toBe(3);
    expect([Math.round(two.getPage(0).getWidth()), Math.round(two.getPage(0).getHeight())]).toEqual([842, 595]);
    const four = await pdforg.pipeline(nodeCtx, [f], { perSheet: 4, pages });
    const d4 = await PDFDocument.load(four.files[0]!.bytes);
    expect(d4.getPageCount()).toBe(2);
    expect([Math.round(d4.getPage(0).getWidth()), Math.round(d4.getPage(0).getHeight())]).toEqual([595, 842]);
    expect(four.message).toMatch(/^2 pages · /);
  });
  it('keeps blank pages as empty cells when several go on one sheet', async () => {
    const r = await pdforg.pipeline(nodeCtx, [await widths(595, 595, 595)], { perSheet: 4, pages: initPages(3) });
    expect((await PDFDocument.load(r.files[0]!.bytes)).getPageCount()).toBe(1);
  });
  it('refuses when every page is deleted, and pages outside the file', async () => {
    const f = await widths(100, 200);
    await expect(pdforg.pipeline(nodeCtx, [f], { perSheet: 1, pages: initPages(2).map(p => ({ ...p, del: true })) })).rejects.toThrow('Keep at least one page');
    await expect(pdforg.pipeline(nodeCtx, [f], { perSheet: 1, pages: [{ n: 5, rot: 0, del: false }] })).rejects.toThrow('Choose pages');
  });
  it('validates options with zod', async () => {
    const f = await widths(100);
    for (const bad of [{ perSheet: 3, pages: initPages(1) }, { perSheet: 1, pages: [{ n: 1, rot: 45, del: false }] }, { perSheet: 1, pages: [] }, { perSheet: 1, pages: [{ n: 0, rot: 0, del: false }] }])
      await expect(pdforg.pipeline(nodeCtx, [f], bad as never)).rejects.toThrow();
  });
});
