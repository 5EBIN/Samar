import { describe, expect, it } from 'vitest';
import '../../helpers-pdfjs';
import { looksScanned, pdftext, toMarkdown, wordCount } from '@/tools/pdftext/tool';
import { inFile, nodeCtx, samplePdf } from '../../helpers-tools';

describe('PDF to text', () => {
  it('builds the demo Markdown, word count and scan check', () => {
    expect(toMarkdown(['one two', 'three'])).toBe('## Page 1\n\none two\n\n## Page 2\n\nthree');
    expect(wordCount(' a  b\nc ')).toBe(3);
    expect(wordCount('')).toBe(0);
    expect(looksScanned(['', ''])).toBe(true);
    expect(looksScanned(['x'.repeat(39), ''])).toBe(true);
    expect(looksScanned(['x'.repeat(40), ''])).toBe(false);
  });
  it('reads the text layer of every page into Markdown', async () => {
    const f = await samplePdf('Lecture notes', 2);
    const r = await pdftext.pipeline(nodeCtx, [f], {});
    expect(r.files[0]).toMatchObject({ name: 'Lecture notes.md', type: 'text/markdown' });
    const md = new TextDecoder().decode(r.files[0]!.bytes);
    expect(md.startsWith('## Page 1\n\nLecture notes · page 1')).toBe(true);
    expect(md).toContain('## Page 2\n\nLecture notes · page 2');
    expect(md.match(/Sample line 18: this PDF was generated/g)).toHaveLength(2);
    expect(r.kind).toBe('ok');
    expect(r.stats).toMatchObject({ pages: 2, hasText: 1 });
    expect(r.stats!.words).toBeGreaterThan(300);
  });
  it('warns when a PDF has no text layer', async () => {
    const img = await nodeCtx.run('pdf-lib', { op: 'compose', pages: [{ size: [100, 100], image: Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), c => c.charCodeAt(0)).buffer, kind: 'jpg', box: { x: 0, y: 0, width: 100, height: 100 } }] });
    const r = await pdftext.pipeline(nodeCtx, [inFile('scan.pdf', img.bytes!, 'application/pdf')], {});
    expect(r.kind).toBe('warn');
    expect(r.message).toBe('Little or no text: this looks like a scan. Use OCR instead.');
    expect(r.stats).toMatchObject({ pages: 1, words: 0, hasText: 0 });
  });
  it('takes one PDF and no options', async () => {
    const f = await samplePdf('A', 1);
    await expect(pdftext.pipeline(nodeCtx, [f, f], {})).rejects.toThrow('At most 1 files');
    await expect(pdftext.pipeline(nodeCtx, [], {})).rejects.toThrow('Add a PDF.');
    await expect(pdftext.pipeline(nodeCtx, [f], { x: 1 } as never)).rejects.toThrow();
    await expect(pdftext.pipeline(nodeCtx, [inFile('a.pdf', new Uint8Array([1, 2, 3]), 'application/pdf')], {})).rejects.toThrow('not a PDF that can be read');
  });
});
