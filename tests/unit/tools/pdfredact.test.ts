import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import '../../helpers-pdfjs';
import { findBoxes } from '@/engines/pdfjs';
import { boxAt, FLAT_SCALE, markedPages, pdfredact } from '@/tools/pdfredact/tool';
import { fakeCtx, inFile, nodeCtx, pdfHasText, solidPng } from '../../helpers-tools';

const letter = async () => inFile('offer-letter-sample.pdf', (await nodeCtx.run('pdf-lib', { op: 'letter' })).bytes!, 'application/pdf');
/** nodeCtx, with pdf.js render (canvas-bound) answering with a grey PNG of the page size for each page asked for. */
const renderCtx = (seen: unknown[]) => fakeCtx({
  'pdfjs:render': i => ({ numPages: 2, pages: (i.pages as number[]).map(n => ({ n, bytes: solidPng(8, 8), width: 8, height: 8, ptWidth: 595, ptHeight: 842 })) }),
}, seen);
const textOf = async (bytes: Uint8Array) => (await nodeCtx.run('pdfjs', { op: 'text', pdf: bytes.slice().buffer })).text!;

describe('Redact PDF', () => {
  it('finds matches as the demo did: width split by characters, 1 pt padding, 0.28 below and 0.95 above the baseline', () => {
    const flip = (r: number[]) => [r[0]!, 842 - r[1]!, r[2]!, 842 - r[3]!];
    const items = [{ str: 'Monthly salary: AED', width: 190, transform: [10, 0, 0, 10, 50, 600] }, { str: 'SALARY salary', width: 130, transform: [10, 0, 0, 10, 0, 100] }, { str: '' }];
    const b = findBoxes(items, '  Salary ', flip);
    expect(b).toHaveLength(3);
    expect(b[0]![0]).toBeCloseTo(50 + 80 - 1); expect(b[0]![2]).toBeCloseTo(60 + 2);
    expect(b[0]![1]).toBeCloseTo(842 - 609.5); expect(b[0]![3]).toBeCloseTo(12.3);
    expect(b[2]![0]).toBeCloseTo(70 - 1);
    expect(findBoxes(items, ' ', flip)).toEqual([]);
  });
  it('marks every match in the sample letter, page by page', async () => {
    const f = await letter();
    const s = await nodeCtx.run('pdfjs', { op: 'find', pdf: f.bytes.slice(0), query: 'salary' });
    expect(s.count).toBe(1);
    expect(Object.keys(s.boxes!)).toEqual(['1']);
    const [x, y, w, h] = s.boxes![1]![0]!;
    // "Monthly salary: AED 18,500" is drawn at x 50, baseline y 710 - 4×34 = 574 (268 from the top), 14 pt.
    expect(x).toBeGreaterThan(50); expect(x).toBeLessThan(120);
    expect(y).toBeCloseTo(268 - 14 * 0.95, 0); expect(h).toBeCloseTo(14 * 1.23, 0); expect(w).toBeGreaterThan(30);
    const e = await nodeCtx.run('pdfjs', { op: 'find', pdf: f.bytes.slice(0), query: '@example.com' });
    expect(e.count).toBe(2);
    expect(Object.keys(e.boxes!)).toEqual(['1', '2']);
  });
  it('rebuilds only the marked pages from their blacked-out picture, and the text under them is gone from the file', async () => {
    const f = await letter(), seen: Record<string, unknown>[] = [];
    expect(pdfHasText(new Uint8Array(f.bytes), 'salary')).toBe(true); // the search works on the original
    const box: [number, number, number, number] = [100, 250, 120, 20];
    const r = await pdfredact.pipeline(renderCtx(seen), [f], { boxes: { '1': [box], '2': [] }, stripMeta: true });
    expect(r.files[0]).toMatchObject({ name: 'offer-letter-sample-redacted.pdf', type: 'application/pdf' });
    expect(r.message).toBe('Redacted 1 page. The text under the boxes no longer exists in the file.');
    expect(seen[0]).toMatchObject({ op: 'render', scale: FLAT_SCALE, type: 'image/png', pages: [1], redact: { 1: [box] } });
    const out = r.files[0]!.bytes;
    const text = await textOf(out);
    expect(text[0]).toBe('');
    expect(text[1]).toContain('Notice period: 30 days');
    for (const s of ['salary', 'Aisha', 'AE07 0000', 'aisha@example.com']) expect(pdfHasText(out, s), s).toBe(false);
    expect(pdfHasText(out, 'omar@example.com')).toBe(true);
    const d = await PDFDocument.load(out, { updateMetadata: false });
    expect(d.getPageCount()).toBe(2);
    expect(d.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
    expect([d.getTitle() ?? '', d.getAuthor() ?? '', d.getProducer() ?? '', d.getCreator() ?? '']).toEqual(['', '', '', '']);
  });
  it('keeps the title and author when metadata is not removed', async () => {
    const r = await pdfredact.pipeline(renderCtx([]), [await letter()], { boxes: { '2': [[0, 0, 10, 10]] }, stripMeta: false });
    const d = await PDFDocument.load(r.files[0]!.bytes, { updateMetadata: false });
    expect([d.getTitle(), d.getAuthor()]).toEqual(['Offer letter', 'HR Department']);
    expect((await textOf(r.files[0]!.bytes))[0]).toContain('Monthly salary');
  });
  it('does not carry a redacted page back in through a link on a page that is kept', async () => {
    const src = await PDFDocument.create(), font = await src.embedFont(StandardFonts.Helvetica);
    const p1 = src.addPage([300, 300]); p1.drawText('TOPSECRETWORD', { x: 20, y: 200, size: 14, font });
    const p2 = src.addPage([300, 300]); p2.drawText('Public page', { x: 20, y: 200, size: 14, font });
    const link = src.context.register(src.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [p1.ref, PDFName.of('Fit')] }));
    p2.node.set(PDFName.of('Annots'), src.context.obj([link]));
    const f = inFile('linked.pdf', await src.save({ useObjectStreams: false }), 'application/pdf');
    expect(pdfHasText(new Uint8Array(f.bytes), 'TOPSECRETWORD')).toBe(true);
    const r = await pdfredact.pipeline(fakeCtx({ 'pdfjs:render': () => ({ numPages: 2, pages: [{ n: 1, bytes: solidPng(4, 4), width: 4, height: 4, ptWidth: 300, ptHeight: 300 }] }) }), [f], { boxes: { '1': [[0, 0, 300, 300]] }, stripMeta: true });
    expect(pdfHasText(r.files[0]!.bytes, 'TOPSECRETWORD')).toBe(false);
    expect(pdfHasText(r.files[0]!.bytes, 'Public page')).toBe(true);
  });
  it('checks its options and input', async () => {
    const f = await letter(), ctx = renderCtx([]);
    await expect(pdfredact.pipeline(ctx, [f], { boxes: {}, stripMeta: true })).rejects.toThrow('Mark at least one area to redact.');
    await expect(pdfredact.pipeline(ctx, [f], { boxes: { '1': [] }, stripMeta: true })).rejects.toThrow('Mark at least one area to redact.');
    await expect(pdfredact.pipeline(ctx, [f], { boxes: { '0': [[0, 0, 1, 1]] }, stripMeta: true })).rejects.toThrow();
    await expect(pdfredact.pipeline(ctx, [f], { boxes: { '1': [[0, 0, -1, 1]] }, stripMeta: true })).rejects.toThrow();
    await expect(pdfredact.pipeline(ctx, [f], { boxes: { '1': [[0, 0, NaN, 1]] }, stripMeta: true })).rejects.toThrow();
    await expect(pdfredact.pipeline(ctx, [f], { boxes: { '1': Array(5001).fill([0, 0, 1, 1]) }, stripMeta: true })).rejects.toThrow();
    await expect(pdfredact.pipeline(ctx, [f], { boxes: { '1': [[0, 0, 1, 1]] } } as never)).rejects.toThrow();
    await expect(pdfredact.pipeline(ctx, [], { boxes: { '1': [[0, 0, 1, 1]] }, stripMeta: true })).rejects.toThrow('Add a PDF.');
    await expect(pdfredact.pipeline(ctx, [inFile('a.png', solidPng(2, 2), 'image/png')], { boxes: { '1': [[0, 0, 1, 1]] }, stripMeta: true })).rejects.toThrow('not a supported file');
    await expect(nodeCtx.run('pdf-lib', { op: 'redact', pdf: f.bytes.slice(0), flat: [{ n: 3, png: solidPng(2, 2).buffer as ArrayBuffer, size: [1, 1] }], stripMeta: true })).rejects.toThrow('Choose pages that are in the file.');
  });
  it('lists marked pages in order and finds the box under a tap', () => {
    expect(markedPages({ '10': [[0, 0, 1, 1]], '2': [[0, 0, 1, 1]], '3': [] })).toEqual([2, 10]);
    expect(boxAt([[10, 10, 20, 20], [0, 0, 100, 100]], 15, 15)).toBe(0);
    expect(boxAt([[10, 10, 20, 20]], 5, 5)).toBe(-1);
  });
});
