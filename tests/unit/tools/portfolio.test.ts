import { describe, expect, it } from 'vitest';
import { cells, fit, MB, nextPass, PAGES, pageCount, pdfName, portfolio, size } from '@/tools/portfolio/tool';
import { fakeCtx, inFile, nodeCtx, TINY_JPEG } from '../../helpers-tools';

/** A fake JPEG encoder whose output grows with pixels and quality, like a real one: TINY_JPEG plus padding after its end marker. */
const sizedEncode = (perPixel: number) => (i: Record<string, unknown>) => {
  const w = i.width as number, h = i.height as number, q = i.quality as number;
  const b = new Uint8Array(TINY_JPEG.length + Math.round(w * h * q * perPixel));
  b.set(TINY_JPEG);
  return { bytes: b, width: w, height: h, type: 'image/jpeg' };
};
const img = (name: string) => inFile(name, new Uint8Array(10), 'image/jpeg');

describe('Portfolio PDF maker', () => {
  it('lays pages out on the demo grid: side by side on landscape, stacked on portrait, 2×2 for four', () => {
    const [W, H] = PAGES.a3l;
    expect(cells(W, H, 1)).toEqual([{ x: 36, y: 36, w: 1119, h: 770 }]);
    expect(cells(W, H, 2)).toEqual([{ x: 36, y: 36, w: 550.5, h: 770 }, { x: 604.5, y: 36, w: 550.5, h: 770 }]);
    const p = cells(...PAGES.a4p, 2);
    expect(p.map(c => [c.x, c.y])).toEqual([[36, 36], [36, 36 + p[0]!.h + 18]]);
    expect(cells(...PAGES.a4l, 4).map(c => [c.x, c.y])).toEqual([[36, 36], [36 + 376 + 18, 36], [36, 36 + 252.5 + 18], [36 + 376 + 18, 36 + 252.5 + 18]]);
    // A 4:3 image in a tall cell is centred in the space above its caption.
    expect(fit(2000, 1500, { x: 0, y: 0, w: 400, h: 700 }, 14)).toEqual({ x: 0, y: (686 - 300) / 2, w: 400, h: 300 });
  });
  it('counts pages with the cover, steps quality the way the demo did, and names the file from the title', () => {
    expect([pageCount(0, 2), pageCount(1, 2), pageCount(5, 2), pageCount(5, 4)]).toEqual([0, 2, 4, 3]);
    expect(nextPass(0.82, 1.6, 0.8)).toEqual({ q: 0.82 * 0.85, sc: 1.6 * 0.92 });
    expect(nextPass(0.82, 1.6, 0.3)).toEqual({ q: 0.82 * 0.7, sc: 1.6 * 0.8 });
    expect(nextPass(0.31, 0.61, 0.1)).toEqual({ q: 0.3, sc: 0.6 });
    expect([size(999_999), size(9_800_000), size(10_270_000)]).toEqual(['1000.0 KB', '9.80 MB', '10.27 MB']);
    expect([pdfName('Architecture Portfolio'), pdfName('ملف أعمال 2026'), pdfName('../..'), pdfName('A/B: C')]).toEqual(['Architecture-Portfolio.pdf', 'ملف-أعمال-2026.pdf', 'portfolio.pdf', 'AB-C.pdf']);
  });
  it('builds a cover and the image pages, and lowers quality in passes until the PDF fits', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ 'canvas:size': () => ({ width: 2000, height: 1500 }), 'canvas:encode': sizedEncode(0.5) }, seen);
    const files = ['site-plan.jpg', 'section.jpg', 'model.jpg'].map(img);
    const r = await portfolio.pipeline(ctx, files, { page: 'a3l', perPage: 2, title: 'Studio work', author: 'A. Student', limitMb: 0.5, captions: true });
    const enc = seen.filter(s => s.op === 'encode');
    // First pass: 1.6 pixels per point of the 550.5 pt cell, at 82% quality, as JPEG on white.
    expect(enc[0]).toMatchObject({ type: 'image/jpeg', quality: 0.82, width: 881, height: 661, background: '#fff' });
    expect(r.stats!.passes).toBeGreaterThan(1);
    expect(enc).toHaveLength(3 * r.stats!.passes!);
    expect(enc.at(-1)!.quality as number).toBeLessThan(0.82);
    expect(r.stats).toMatchObject({ fits: 1, images: 3, pages: 3, dropped: 0 });
    expect(r.files[0]!.bytes.length).toBeLessThanOrEqual(0.5 * MB);
    expect(r).toMatchObject({ kind: 'ok', files: [{ name: 'Studio-work.pdf', type: 'application/pdf' }] });
    expect(r.message).toMatch(/^Fits under 0\.5 MB \(\d passes, \d+% quality\)\.$/);
    const info = await nodeCtx.run('pdf-lib', { op: 'info', pdf: r.files[0]!.bytes.slice().buffer });
    expect(info.sizes).toEqual([[1191, 842], [1191, 842], [1191, 842]]);
  });
  it('stops after 7 passes and says so when the limit cannot be reached', async () => {
    const ctx = fakeCtx({ 'canvas:size': () => ({ width: 4000, height: 3000 }), 'canvas:encode': sizedEncode(4) });
    const r = await portfolio.pipeline(ctx, [img('a.jpg'), img('b.jpg')], { page: 'a3l', perPage: 1, limitMb: 0.5 });
    expect(r.stats).toMatchObject({ passes: 7, fits: 0 });
    expect(r.kind).toBe('warn');
    expect(r.message).toMatch(/^Smallest reachable is [\d.]+ (KB|MB)\. Use fewer images per page or a higher limit\.$/);
  });
  it('leaves out characters the built-in fonts cannot draw, and says how many', async () => {
    const ctx = fakeCtx({ 'canvas:size': () => ({ width: 100, height: 100 }), 'canvas:encode': sizedEncode(0) });
    const r = await portfolio.pipeline(ctx, [img('واجهة.jpg')], { title: 'Portfolio – مرحبا', author: 'Ana Núñez', captions: true });
    // Five Arabic letters in the title and five in the caption; the en dash and ñ, ú are in the font.
    expect(r.stats!.dropped).toBe(10);
    expect(r.kind).toBe('warn');
    expect(r.message).toMatch(/10 characters in the cover or captions can't be drawn/);
  });
  it('validates options and input', async () => {
    const ctx = fakeCtx({});
    await expect(portfolio.pipeline(ctx, [], {})).rejects.toThrow('Add at least one image.');
    await expect(portfolio.pipeline(ctx, [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], {})).rejects.toThrow('not a supported file');
    for (const bad of [{ page: 'a5' }, { perPage: 3 }, { limitMb: 0.1 }, { limitMb: 5000 }, { title: 'x'.repeat(201) }, { x: 1 }])
      await expect(portfolio.pipeline(ctx, [img('a.jpg')], bad as never)).rejects.toThrow();
  });
});
