import { describe, expect, it } from 'vitest';
import { imgkb, searchToTarget } from '@/tools/imgkb/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

// A stand-in encoder whose size grows with pixels and quality, like JPEG.
const sizeOf = (w: number, h: number, q: number, floor = 0) => Math.round(floor + w * h * (0.05 + q) * 0.4);
const enc = (floor = 0) => async (w: number, h: number, q: number) => new Uint8Array(sizeOf(w, h, q, floor));

describe('searchToTarget (the demo search)', () => {
  it('keeps full size and finds a quality within the target', async () => {
    const r = (await searchToTarget(enc(), 400, 300, 30 * 1024))!;
    expect(r.bytes.length).toBeLessThanOrEqual(30 * 1024);
    expect([r.width, r.height]).toEqual([400, 300]);
    expect(r.quality).toBeGreaterThan(0.4);
    // the next quality step up would not fit
    expect(sizeOf(400, 300, r.quality + 0.95 / 256 * 4)).toBeGreaterThan(30 * 1024 * 0.95);
  });
  it('shrinks the dimensions only when the lowest quality is too big', async () => {
    const r = (await searchToTarget(enc(), 4000, 3000, 50 * 1024))!;
    expect(r.bytes.length).toBeLessThanOrEqual(50 * 1024);
    expect(r.width).toBeLessThan(4000);
    expect(r.width / r.height).toBeCloseTo(4 / 3, 1);
  });
  it('gives up after six passes', async () => {
    expect(await searchToTarget(enc(100_000), 400, 300, 5 * 1024)).toBeNull();
  });
});

describe('Compress image to KB', () => {
  const ctx = (floor = 0, seen: unknown[] = []) => fakeCtx({
    'canvas:size': () => ({ width: 2000, height: 1500 }),
    'canvas:encode': i => ({ bytes: new Uint8Array(sizeOf(i.width as number, i.height as number, i.quality as number, floor)), width: i.width, height: i.height }),
  }, seen);
  const photo = inFile('photo.jpg', new Uint8Array(900_000), 'image/jpeg');

  it('hits the target, says what it did and names the file after the target', async () => {
    const seen: Record<string, unknown>[] = [];
    const r = await imgkb.pipeline(ctx(0, seen), [photo], { targetKb: 50, format: 'image/jpeg', label: '50kb' });
    expect(r.files[0]!.bytes.length).toBeLessThanOrEqual(50 * 1024);
    expect(r.files[0]!.name).toBe('photo-50kb.jpg');
    expect(r.message).toMatch(/^[\d.]+ KB at \d+% quality, \d+×\d+px \(resized to fit\)\.$/);
    expect(seen.filter(s => s.op === 'encode').every(s => s.background === '#fff' && s.type === 'image/jpeg')).toBe(true);
  });
  it('MB targets and WebP', async () => {
    const r = await imgkb.pipeline(ctx(), [photo], { targetKb: 2048, format: 'image/webp', label: '2mb' });
    expect(r.files[0]!.name).toBe('photo-2mb.webp');
    expect(r.files[0]!.bytes.length).toBeLessThanOrEqual(2048 * 1024);
    expect(r.message).not.toContain('resized');
  });
  it('says so when the size cannot be reached', async () => {
    await expect(imgkb.pipeline(ctx(1e7), [photo], { targetKb: 5, format: 'image/jpeg' })).rejects.toThrow('Could not reach that size');
  });
  it('validates options and input type', async () => {
    for (const bad of [{ targetKb: 1, format: 'image/jpeg' }, { targetKb: 50, format: 'image/png' }, { targetKb: 50, format: 'image/jpeg', label: '../x' }])
      await expect(imgkb.pipeline(ctx(), [photo], bad as never)).rejects.toThrow();
    await expect(imgkb.pipeline(ctx(), [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], { targetKb: 50, format: 'image/jpeg' })).rejects.toThrow('not a supported file');
  });
});
