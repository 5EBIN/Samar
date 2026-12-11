import { describe, expect, it } from 'vitest';
import { imgpdf, layout } from '@/tools/imgpdf/tool';
import { fakeCtx, inFile, nodeCtx, TINY_JPEG } from '../../helpers-tools';

describe('Images to PDF', () => {
  it('lays an image out as the demo did: scaled to fit inside the margins and centred', () => {
    const a4 = layout(1200, 800, { pageSize: 'a4', margin: 24 });
    expect(a4.size).toEqual([595, 842]);
    for (const [k, v] of Object.entries({ x: 24, y: 421 - 547 * 800 / 1200 / 2, width: 547, height: 547 * 800 / 1200 })) expect(a4.box[k as 'x']).toBeCloseTo(v, 9);
    expect(layout(1000, 2000, { pageSize: 'letter', margin: 0 })).toEqual({ size: [612, 792], box: { x: (612 - 396) / 2, y: 0, width: 396, height: 792 } });
    const fit = layout(800, 600, { pageSize: 'fit', margin: 48 });
    expect(fit.size).toEqual([696, 546]);
    expect(fit.box).toEqual({ x: 48, y: 48, width: 600, height: 450 });
  });
  it('re-encodes every image as a JPEG on white and puts one per page, in order', async () => {
    const seen: Record<string, unknown>[] = [];
    const sizes = [[400, 300], [300, 400]];
    let i = 0;
    const ctx = fakeCtx({ 'canvas:encode': () => { const [width, height] = sizes[i++ % 2]!; return { bytes: TINY_JPEG.slice(), width, height, type: 'image/jpeg' }; } }, seen);
    const r = await imgpdf.pipeline(ctx, [inFile('a.png', new Uint8Array(10), 'image/png'), inFile('b.webp', new Uint8Array(10), 'image/webp')], { pageSize: 'fit', margin: 0 });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ op: 'encode', type: 'image/jpeg', quality: 0.88, background: '#fff' });
    expect(r.files[0]).toMatchObject({ name: 'images.pdf', type: 'application/pdf' });
    expect(r.message).toMatch(/^2 pages · /);
    const info = await nodeCtx.run('pdf-lib', { op: 'info', pdf: r.files[0]!.bytes.slice().buffer });
    expect(info.sizes).toEqual([[300, 225], [225, 300]]);
  });
  it('validates options and input', async () => {
    const ctx = fakeCtx({});
    await expect(imgpdf.pipeline(ctx, [], { pageSize: 'a4', margin: 24 })).rejects.toThrow('Add at least one image.');
    await expect(imgpdf.pipeline(ctx, [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], { pageSize: 'a4', margin: 24 })).rejects.toThrow('not a supported file');
    for (const bad of [{ pageSize: 'a3', margin: 24 }, { pageSize: 'a4', margin: 12 }, { pageSize: 'a4', margin: 24, x: 1 }])
      await expect(imgpdf.pipeline(ctx, [inFile('a.png', new Uint8Array(4), 'image/png')], bad as never)).rejects.toThrow();
  });
});
