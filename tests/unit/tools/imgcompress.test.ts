import { describe, expect, it } from 'vitest';
import { imgcompress, MOZ_SPAN, targetSearch } from '@/tools/imgcompress/tool';
import { isWebp, OXIPNG_MAX_PIXELS } from '@/tools/imgcodecs';
import { fakeCtx, inFile } from '../../helpers-tools';

// Node has no canvas and does not load the jSquash wasm: these fakes stand in, and record every call.
const WEBP = (n: number) => { const b = new Uint8Array(Math.max(16, n)); b.set([0x52, 0x49, 0x46, 0x46], 0); b.set([0x57, 0x45, 0x42, 0x50], 8); return b; };
const png = inFile('holiday.png', new Uint8Array(2000), 'image/png');
/** Lossy fakes write their quality into the first byte, so the fake SSIM can depend on quality alone. */
const q0 = (n: number, q: number) => { const b = new Uint8Array(Math.max(16, n)); b[0] = q; return b; };
function ctxFor(seen: Record<string, unknown>[], o: { size?: [number, number]; webp?: boolean; luma?: (b: Uint8Array) => number; moz?: number } = {}) {
  const [w, h] = o.size ?? [10, 10];
  let lumaCalls = 0;
  return fakeCtx({
    'canvas:size': () => ({ width: w, height: h }),
    'canvas:encode': i => {
      const n = i.type === 'image/png' ? 3000 : Math.round(1000 * ((i.quality as number) ?? 1));
      const b = i.type === 'image/webp' && o.webp !== false ? WEBP(n) : i.type === 'image/jpeg' ? q0(n, Math.round(100 * (i.quality as number))) : new Uint8Array(n);
      return { bytes: b, width: w, height: h, type: i.type === 'image/webp' && o.webp === false ? 'image/png' : i.type };
    },
    'canvas:resample': i => ({ bytes: new Uint8Array((i.width as number) * (i.height as number) * 4), width: i.width, height: i.height }),
    // The first luma call is the original; later ones are 0 (the same as it) when o.luma says the file looks the same.
    'canvas:luma': i => ({ luma: Float32Array.of(lumaCalls++ === 0 || (o.luma ?? (() => 1))(new Uint8Array(i.image as ArrayBuffer)) ? 0 : 255), width: 1, height: 1 }),
    'jsquash:encode': i => ({ bytes: q0(Math.round((i.format === 'avif' ? 400 : i.format === 'jpeg' ? (o.moz ?? 800) : 900) * (i.quality as number) / 100), i.quality as number) }),
    'jsquash:png': () => ({ bytes: new Uint8Array(1200) }),
  }, seen);
}

describe('Image compressor', () => {

  it('re-encodes at the chosen quality and format and reports the saving', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = ctxFor(seen);
    const r = await imgcompress.pipeline(ctx, [png], { quality: 50, format: 'image/webp' });
    expect(seen.at(-1)).toMatchObject({ op: 'encode', type: 'image/webp', quality: 0.5 });
    expect(r.files[0]).toMatchObject({ name: 'holiday.webp', type: 'image/webp' });
    expect(r.stats).toEqual({ before: 2000, after: 500, saved: 75, quality: 50, mozjpeg: 0 });
    const j = await imgcompress.pipeline(ctx, [png], { quality: 95, format: 'image/jpeg' });
    expect(j.files[0]!.name).toBe('holiday.jpg');
    expect(seen.some(s => s.op === 'resample' || s.format)).toBe(false); // a picked JPEG or WebP quality loads no extra codec
  });
  it('shows 0% when the output is larger', async () => {
    const r = await imgcompress.pipeline(ctxFor([]), [inFile('t.png', new Uint8Array(100), 'image/png')], { quality: 90, format: 'image/jpeg' });
    expect(r.stats!.saved).toBe(0);
  });
  it('validates options and input type', async () => {
    const ctx = ctxFor([]);
    for (const bad of [{ quality: 10, format: 'image/webp' }, { quality: 50, format: 'image/gif' }, { quality: 50.5, format: 'image/webp' }, { quality: 50, format: 'image/webp', target: 'yes' }])
      await expect(imgcompress.pipeline(ctx, [png], bad as never)).rejects.toThrow();
    await expect(imgcompress.pipeline(ctx, [inFile('a.txt', new Uint8Array(4), 'text/plain')], { quality: 50, format: 'image/webp' })).rejects.toThrow('not a supported file');
  });
});

describe('Target quality (group 10 part 3.2)', () => {
  const enc = async (q: number) => new Uint8Array(q * 10);
  it('finds the lowest quality that reaches the target, in about 7 tries', async () => {
    const r = await targetSearch(enc, async b => b.length / 1000, 0.6); // SSIM = q / 100
    expect(r).toMatchObject({ reached: true, best: { q: 60 } });
    expect(r.tries).toBeLessThanOrEqual(8);
  });
  it('keeps the smallest file that reached it, even at a higher quality', async () => {
    const odd = async (q: number) => new Uint8Array(q === 70 ? 100 : q * 10);
    const r = await targetSearch(odd, async b => (b.length === 100 ? 0.99 : b.length / 1000), 0.6, 20, 95);
    expect(r.best.bytes.length).toBeLessThanOrEqual(600);
  });
  it('says when even the highest quality falls short', async () => {
    const r = await targetSearch(enc, async () => 0.5, 0.98);
    expect(r).toMatchObject({ reached: false, best: { q: 95 }, tries: 1 });
  });
  it('JPEG tries MozJPEG above the browser\'s quality and keeps the smaller file', async () => {
    const seen: Record<string, unknown>[] = [];
    const looks = (b: Uint8Array) => (b[0]! >= 60 ? 1 : 0); // looks the same from quality 60 on, in either encoder
    const r = await imgcompress.pipeline(ctxFor(seen, { luma: looks }), [png], { quality: 50, format: 'image/jpeg', target: true });
    const moz = seen.filter(s => s.format === 'jpeg').map(s => s.quality as number);
    expect(Math.min(...moz)).toBeGreaterThanOrEqual(60);
    expect(Math.max(...moz)).toBeLessThanOrEqual(60 + MOZ_SPAN);
    expect(seen.find(s => s.op === 'resample')).toMatchObject({ srgb: true, background: '#fff', width: 10, height: 10 });
    expect(r.stats).toMatchObject({ after: 480, quality: 60, mozjpeg: 1 }); // MozJPEG 480 B beats the browser's 600 B
    expect(r.message).toMatch(/quality 60 \(MozJPEG\), looks the same/);
    const r2 = await imgcompress.pipeline(ctxFor([], { luma: looks, moz: 1200 }), [png], { quality: 50, format: 'image/jpeg', target: true });
    expect(r2.stats).toMatchObject({ after: 600, quality: 60, mozjpeg: 0 }); // MozJPEG larger: the browser's file stays
  });
  it('PNG is lossless: the browser PNG, then OxiPNG when smaller, and no quality search', async () => {
    const seen: Record<string, unknown>[] = [];
    const r = await imgcompress.pipeline(ctxFor(seen), [png], { quality: 50, format: 'image/png', target: true });
    expect(seen.map(s => s.op)).toEqual(['size', 'encode', 'png']);
    expect(r.files[0]).toMatchObject({ name: 'holiday.png', type: 'image/png' });
    expect(r.stats!.after).toBe(1200);
    expect(r.message).toMatch(/lossless, same pixels$/);
    const big: Record<string, unknown>[] = [];
    const b = await imgcompress.pipeline(ctxFor(big, { size: [OXIPNG_MAX_PIXELS / 1000 + 1, 1000] }), [png], { quality: 50, format: 'image/png' });
    expect(big.some(s => s.op === 'png')).toBe(false);
    expect(b.stats!.after).toBe(3000);
    expect(b.message).toMatch(/skipped above 4 megapixels$/);
  });
  it('AVIF encodes with jSquash, keeps transparency, and skips the search above 4 megapixels', async () => {
    const seen: Record<string, unknown>[] = [];
    const r = await imgcompress.pipeline(ctxFor(seen), [png], { quality: 50, format: 'image/avif' });
    expect(seen.find(s => s.op === 'resample')).not.toHaveProperty('background');
    expect(seen.find(s => s.format === 'avif')).toMatchObject({ quality: 50, width: 10, height: 10 });
    expect(r.files[0]).toMatchObject({ name: 'holiday.avif', type: 'image/avif' });
    expect(r.stats!.after).toBe(200);
    const big: Record<string, unknown>[] = [];
    const b = await imgcompress.pipeline(ctxFor(big, { size: [3000, 2000] }), [png], { quality: 40, format: 'image/avif', target: true });
    expect(big.filter(s => s.format === 'avif')).toHaveLength(1);
    expect(big.some(s => s.op === 'luma')).toBe(false);
    expect(b.message).toMatch(/search is skipped for AVIF above 4 megapixels/);
  });
  it('WebP falls back to jSquash where the browser writes PNG instead (Safari)', async () => {
    const seen: Record<string, unknown>[] = [];
    const r = await imgcompress.pipeline(ctxFor(seen, { webp: false }), [png], { quality: 50, format: 'image/webp' });
    expect(seen.find(s => s.format === 'webp')).toMatchObject({ quality: 50 });
    expect(r.stats!.after).toBe(450);
    expect(isWebp(WEBP(20))).toBe(true);
    expect(isWebp(new Uint8Array(20))).toBe(false);
  });
});
