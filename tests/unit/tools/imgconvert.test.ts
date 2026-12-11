import { describe, expect, it } from 'vitest';
import { change, imgconvert, smallest } from '@/tools/imgconvert/tool';
import { cropRect, imgresize, keep } from '@/tools/imgresize/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const SIZES: Record<string, number> = { 'image/webp': 300, 'image/jpeg': 500, 'image/png': 1500, 'image/avif': 200 };
const png = inFile('logo.png', new Uint8Array(1000), 'image/png');

describe('Image converter', () => {
  it('encodes every format at the chosen quality and marks the smallest', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ 'canvas:encode': i => ({ bytes: new Uint8Array(SIZES[i.type as string]!), width: 1, height: 1, type: i.type }) }, seen);
    const r = await imgconvert.pipeline(ctx, [png], { quality: 85 });
    expect(seen.map(s => [s.type, s.quality])).toEqual([['image/webp', 0.85], ['image/jpeg', 0.85], ['image/png', 0.85], ['image/avif', 0.85]]);
    expect(r.files.map(f => f.name)).toEqual(['logo.webp', 'logo.jpg', 'logo.png', 'logo.avif']);
    expect(smallest(r.files)).toBe('image/avif');
    expect(r.message).toBe('Smallest: AVIF, 200 B (-80% vs original).');
    expect(change(1500, 1000)).toBe(50);
  });
  it('drops AVIF when the browser writes PNG instead', async () => {
    const ctx = fakeCtx({ 'canvas:encode': i => ({ bytes: new Uint8Array(SIZES[i.type as string]!), width: 1, height: 1, type: i.type === 'image/avif' ? 'image/png' : i.type }) });
    const r = await imgconvert.pipeline(ctx, [png], { quality: 85 });
    expect(r.files.map(f => f.type)).toEqual(['image/webp', 'image/jpeg', 'image/png']);
    expect(smallest(r.files)).toBe('image/webp');
  });
  it('validates the quality and the file type', async () => {
    const ctx = fakeCtx({});
    for (const q of [29, 101, 50.5]) await expect(imgconvert.pipeline(ctx, [png], { quality: q })).rejects.toThrow();
    await expect(imgconvert.pipeline(ctx, [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], { quality: 85 })).rejects.toThrow('not a supported file');
  });
});

describe('Resize and crop', () => {
  it('crops the largest centred rectangle of a ratio', () => {
    expect(cropRect(1400, 900, 0)).toEqual([0, 0, 1400, 900]);
    expect(cropRect(1400, 900, 1)).toEqual([250, 0, 900, 900]);
    expect(cropRect(1400, 900, 16 / 9)).toEqual([0, 56.25, 1400, 787.5]);
    expect(cropRect(1400, 900, 9 / 16)).toEqual([446.875, 0, 506.25, 900]);
    expect(keep(700, 1400, 900)).toBe(450);
    expect(keep(0, 1400, 900)).toBe(1);
  });
  it('encodes the crop at the exact size, keeping PNG as PNG', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({
      'canvas:size': () => ({ width: 1400, height: 900 }),
      'canvas:encode': i => ({ bytes: new Uint8Array(10), width: i.width, height: i.height, type: i.type }),
    }, seen);
    const r = await imgresize.pipeline(ctx, [png], { ratio: 1, width: 1080, height: 1080 });
    expect(seen.at(-1)).toMatchObject({ op: 'encode', type: 'image/png', crop: [250, 0, 900, 900], width: 1080, height: 1080 });
    expect(r.files[0]!.name).toBe('logo-1080x1080.png');
    const j = await imgresize.pipeline(ctx, [inFile('me.webp', new Uint8Array(10), 'image/webp')], { ratio: 0, width: 700, height: 450 });
    expect(seen.at(-1)).toMatchObject({ type: 'image/jpeg', quality: 0.9, crop: [0, 0, 1400, 900] });
    expect(j.files[0]!.name).toBe('me-700x450.jpg');
  });
  it('refuses sizes past 8,192 pixels and odd ratios', async () => {
    const ctx = fakeCtx({});
    for (const o of [{ ratio: 0, width: 9000, height: 10 }, { ratio: 0, width: 0, height: 10 }, { ratio: -1, width: 10, height: 10 }, { ratio: 0, width: 10.5, height: 10 }])
      await expect(imgresize.pipeline(ctx, [png], o)).rejects.toThrow();
  });
});
