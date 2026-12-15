import { describe, expect, it } from 'vitest';
import { change, imgconvert, smallest } from '@/tools/imgconvert/tool';
import { cropRect, imgresize, keep } from '@/tools/imgresize/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const SIZES: Record<string, number> = { 'image/webp': 300, 'image/jpeg': 500, 'image/png': 1500, 'image/avif': 200 };
const png = inFile('logo.png', new Uint8Array(1000), 'image/png');
/** A fake browser encode: WebP files carry a RIFF/WEBP header, as real ones do. */
const enc = (type: string) => { const b = new Uint8Array(SIZES[type]!); if (type === 'image/webp') { b.set([0x52, 0x49, 0x46, 0x46]); b.set([0x57, 0x45, 0x42, 0x50], 8); } return b; };
/** What the converter asks besides the encode: the size, OxiPNG (no smaller here) and the pixels for jSquash. */
const BASE = {
  'canvas:size': () => ({ width: 10, height: 10 }),
  'jsquash:png': (i: Record<string, unknown>) => ({ bytes: (i.png as Uint8Array).slice() }),
  'canvas:resample': (i: Record<string, unknown>) => ({ bytes: new Uint8Array((i.width as number) * (i.height as number) * 4), width: i.width, height: i.height }),
};

describe('Image converter', () => {
  it('encodes every format at the chosen quality and marks the smallest', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ ...BASE, 'canvas:encode': i => ({ bytes: enc(i.type as string), width: 1, height: 1, type: i.type }) }, seen);
    const r = await imgconvert.pipeline(ctx, [png], { quality: 85 });
    expect(seen.filter(s => s.op === 'encode').map(s => [s.type, s.quality])).toEqual([['image/webp', 0.85], ['image/jpeg', 0.85], ['image/png', 0.85], ['image/avif', 0.85]]);
    expect(seen.filter(s => s.op === 'png')).toHaveLength(1); // OxiPNG tried on the PNG (the fake is no smaller, so the PNG stays)
    expect(r.files.map(f => f.name)).toEqual(['logo.webp', 'logo.jpg', 'logo.png', 'logo.avif']);
    expect(smallest(r.files)).toBe('image/avif');
    expect(r.message).toBe('Smallest: AVIF, 200 B (-80% vs original).');
    expect(change(1500, 1000)).toBe(50);
  });
  // Before group 10 this test was "drops AVIF when the browser writes PNG instead"; jSquash now writes AVIF and WebP there.
  it('writes AVIF and WebP with jSquash when the browser writes PNG instead, keeping transparency', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ ...BASE, 'canvas:encode': i => ({ bytes: new Uint8Array(SIZES[i.type as string]!), width: 1, height: 1, type: i.type === 'image/avif' ? 'image/png' : i.type }),
      'jsquash:encode': i => ({ bytes: new Uint8Array(i.format === 'avif' ? 250 : 280) }) }, seen);
    const r = await imgconvert.pipeline(ctx, [png], { quality: 85 });
    expect(r.files.map(f => [f.type, f.bytes.length])).toEqual([['image/webp', 280], ['image/jpeg', 500], ['image/png', 1500], ['image/avif', 250]]);
    expect(seen.filter(s => s.format).map(s => [s.format, s.quality])).toEqual([['webp', 85], ['avif', 85]]); // the canvas "WebP" had no RIFF header
    expect(seen.find(s => s.op === 'resample')).toMatchObject({ srgb: true, width: 10, height: 10 });
    expect(seen.find(s => s.op === 'resample')).not.toHaveProperty('background');
    expect(smallest(r.files)).toBe('image/avif');
  });
  it('drops AVIF above 4 megapixels when only jSquash could write it, and says so', async () => {
    const ctx = fakeCtx({ ...BASE, 'canvas:size': () => ({ width: 3000, height: 2000 }), 'canvas:encode': i => ({ bytes: enc(i.type as string), width: 1, height: 1, type: i.type === 'image/avif' ? 'image/png' : i.type }) });
    const r = await imgconvert.pipeline(ctx, [png], { quality: 85 });
    expect(r.files.map(f => f.type)).toEqual(['image/webp', 'image/jpeg', 'image/png']);
    expect(smallest(r.files)).toBe('image/webp');
    expect(r.message).toBe('Smallest: WebP, 300 B (-70% vs original). AVIF skipped above 4 megapixels, because it takes long.');
  });
  it('keeps the OxiPNG version of the PNG when it is smaller (same pixels)', async () => {
    const ctx = fakeCtx({ ...BASE, 'canvas:encode': i => ({ bytes: enc(i.type as string), width: 1, height: 1, type: i.type }), 'jsquash:png': () => ({ bytes: new Uint8Array(900) }) });
    const r = await imgconvert.pipeline(ctx, [png], { quality: 85 });
    expect(r.files.find(f => f.type === 'image/png')!.bytes.length).toBe(900);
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
      ...BASE,
      'canvas:size': () => ({ width: 1400, height: 900 }),
      'canvas:encode': i => ({ bytes: new Uint8Array(10), width: i.width, height: i.height, type: i.type }),
    }, seen);
    const r = await imgresize.pipeline(ctx, [png], { ratio: 1, width: 1080, height: 1080 });
    expect(seen.at(-2)).toMatchObject({ op: 'encode', type: 'image/png', crop: [250, 0, 900, 900], width: 1080, height: 1080 });
    expect(seen.at(-1)).toMatchObject({ op: 'png', level: 2 }); // group 10: OxiPNG on the resized PNG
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
