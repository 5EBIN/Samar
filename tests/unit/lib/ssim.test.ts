import { describe, expect, it } from 'vitest';
import { luma, ssim, ssimLuma } from '@/lib/ssim';

// Group 10 part 3: our own SSIM, checked against a direct per-window computation of the paper's formula.
function rnd(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function plane(w: number, h: number, f: (x: number, y: number) => number) { const p = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[y * w + x] = f(x, y); return p; }

function direct(a: Float32Array, b: Float32Array, w: number, h: number) {
  const g: number[] = []; let s = 0;
  for (let i = 0; i < 11; i++) { g[i] = Math.exp(-((i - 5) ** 2) / 4.5); s += g[i]!; }
  const C1 = 6.5025, C2 = 58.5225; let total = 0, n = 0;
  for (let y = 0; y + 11 <= h; y++) for (let x = 0; x + 11 <= w; x++) {
    let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
    for (let j = 0; j < 11; j++) for (let i = 0; i < 11; i++) {
      const wt = (g[i]! / s) * (g[j]! / s), p = a[(y + j) * w + x + i]!, q = b[(y + j) * w + x + i]!;
      mx += wt * p; my += wt * q; xx += wt * p * p; yy += wt * q * q; xy += wt * p * q;
    }
    const vx = xx - mx * mx, vy = yy - my * my, cv = xy - mx * my;
    total += ((2 * mx * my + C1) * (2 * cv + C2)) / ((mx * mx + my * my + C1) * (vx + vy + C2)); n++;
  }
  return total / n;
}

describe('ssim (group 10)', () => {
  const w = 48, h = 40, r = rnd(7);
  const a = plane(w, h, (x, y) => 128 + 60 * Math.sin(x / 3) * Math.cos(y / 5));
  const noisy = a.map(v => Math.min(255, Math.max(0, v + (r() - 0.5) * 40)));
  const darker = a.map(v => v * 0.7);

  it('is 1 for identical images', () => { expect(ssimLuma(a, a, w, h)).toBeCloseTo(1, 10); });
  it('matches a direct per-window computation of the formula', () => {
    expect(ssimLuma(a, noisy, w, h)).toBeCloseTo(direct(a, noisy, w, h), 9);
    expect(ssimLuma(a, darker, w, h)).toBeCloseTo(direct(a, darker, w, h), 9);
  });
  it('drops as the damage grows and is symmetric', () => {
    const worse = a.map(v => Math.min(255, Math.max(0, v + (r() - 0.5) * 120)));
    expect(ssimLuma(a, worse, w, h)).toBeLessThan(ssimLuma(a, noisy, w, h));
    expect(ssimLuma(noisy, a, w, h)).toBeCloseTo(ssimLuma(a, noisy, w, h), 12);
  });
  it('down-samples large images by round(min side / 256), as the paper does', () => {
    const W = 600, H = 520, big = plane(W, H, (x, y) => 128 + 60 * Math.sin(x / 7) * Math.cos(y / 9)), rr = rnd(3);
    const bn = big.map(v => v + (rr() - 0.5) * 30);
    // f = 2: compare with the direct formula on 2 × 2 means.
    const m = (p: Float32Array) => plane(300, 260, (x, y) => (p[2 * y * W + 2 * x]! + p[2 * y * W + 2 * x + 1]! + p[(2 * y + 1) * W + 2 * x]! + p[(2 * y + 1) * W + 2 * x + 1]!) / 4);
    expect(ssimLuma(big, bn, W, H)).toBeCloseTo(direct(m(big), m(bn), 300, 260), 9);
  });
  it('composites alpha on white and refuses different sizes', () => {
    const img = (rgba: number[]) => ({ width: 1, height: 1, data: new Uint8Array(rgba) });
    expect(luma(img([0, 0, 0, 0]))[0]).toBeCloseTo(255, 6);
    expect(luma(img([255, 0, 0, 255]))[0]).toBeCloseTo(0.299 * 255, 4);
    expect(() => ssim({ width: 2, height: 1, data: new Uint8Array(8) }, { width: 1, height: 1, data: new Uint8Array(4) })).toThrow();
  });
  it('handles images smaller than the window', () => {
    const t = plane(6, 6, (x, y) => x * 20 + y), u = t.map(v => v + 3);
    const s = ssimLuma(t, u, 6, 6); expect(s).toBeGreaterThan(0.9); expect(s).toBeLessThan(1);
  });
});

describe('ssim planes (group 10 target quality)', () => {
  it('lumaPlane then ssimPlane equals ssim on the full images', async () => {
    const { lumaPlane, ssimPlane } = await import('@/lib/ssim');
    const W = 700, H = 530, r = rnd(5), a = new Uint8Array(W * H * 4), b = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) for (let c = 0; c < 4; c++) { const v = c === 3 ? 255 : Math.round(120 + 80 * Math.sin(i / 37 + c)); a[i * 4 + c] = v; b[i * 4 + c] = c === 3 ? 255 : Math.max(0, Math.min(255, v + Math.round((r() - 0.5) * 30))); }
    const A = { width: W, height: H, data: a }, B = { width: W, height: H, data: b };
    const pa = lumaPlane(A), pb = lumaPlane(B);
    expect(pa.width).toBe(350); expect(pa.height).toBe(265);
    expect(ssimPlane(pa.plane, pb.plane, pa.width, pa.height)).toBeCloseTo(ssim(A, B), 12);
  });
});

describe('closeFactor (group 10 target quality)', () => {
  it('keeps images up to 4 megapixels at full size and shrinks larger ones below 4 megapixels', async () => {
    const { closeFactor } = await import('@/lib/ssim');
    expect(closeFactor(2000, 2000)).toBe(1);
    expect(closeFactor(4032, 3024)).toBe(2);
    expect(closeFactor(6000, 4800)).toBe(3);
    for (const [w, h] of [[2001, 2000], [4032, 3024], [6000, 4800], [8000, 8000]] as const) { const f = closeFactor(w, h); expect((w / f) * (h / f)).toBeLessThanOrEqual(4e6); }
  });
});
