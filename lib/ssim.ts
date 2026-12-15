// SSIM (structural similarity, Wang, Bovik, Sheikh and Simoncelli 2004), our own code (Sebin, 12-14, group 10 part 3):
// on luma (Rec. 601), an 11 × 11 Gaussian window with sigma 1.5, K1 0.01 and K2 0.03 on 0–255, after the paper's
// down-sampling of large images by f = max(1, round(min(w, h) / 256)) with an f × f mean. The mean of the SSIM map
// over the area the window fits inside. Used to compare an encoded image with its original (1 is identical).

export type Rgba = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

/** Luma of an RGBA image, alpha composited on white (a transparent pixel compares as the white it shows on). */
export function luma(img: Rgba): Float32Array {
  const { width: w, height: h, data: d } = img, out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = d[i * 4 + 3]! / 255, r = d[i * 4]! * a + 255 * (1 - a), g = d[i * 4 + 1]! * a + 255 * (1 - a), b = d[i * 4 + 2]! * a + 255 * (1 - a);
    out[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return out;
}

function downsample(y: Float32Array, w: number, h: number, f: number): [Float32Array, number, number] {
  if (f <= 1) return [y, w, h];
  const W = Math.floor(w / f), H = Math.floor(h / f), out = new Float32Array(W * H);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    let s = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += y[(Y * f + j) * w + X * f + i]!;
    out[Y * W + X] = s / (f * f);
  }
  return [out, W, H];
}

const KERNEL = (() => { const k = new Float64Array(11); let s = 0; for (let i = 0; i < 11; i++) { k[i] = Math.exp(-((i - 5) ** 2) / (2 * 1.5 * 1.5)); s += k[i]!; } return k.map(v => v / s); })();

/** Gaussian-weighted local means of a, the "valid" part only (the window wholly inside): (w - 10) × (h - 10). */
function blur(a: Float64Array, w: number, h: number): Float64Array {
  const W = w - 10, H = h - 10, tmp = new Float64Array(W * h), out = new Float64Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = 0; k < 11; k++) s += a[y * w + x + k]! * KERNEL[k]!; tmp[y * W + x] = s; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = 0; k < 11; k++) s += tmp[(y + k) * W + x]! * KERNEL[k]!; out[y * W + x] = s; }
  return out;
}

/** SSIM of two luma planes of the same size (down-sampled first, as the paper does). */
export function ssimLuma(a: Float32Array, b: Float32Array, w: number, h: number): number {
  const f = factor(w, h);
  const [x, W, H] = downsample(a, w, h, f), [y] = downsample(b, w, h, f);
  return ssimPlane(x, y, W, H);
}
/** The paper's down-sampling factor for a w × h image (it models viewing a whole image at a typical distance). */
export const factor = (w: number, h: number) => Math.max(1, Math.round(Math.min(w, h) / 256));
/** The factor the target-quality search uses: near full size, so it judges the detail people see when they zoom in. The
 *  paper's factor shrinks a 12-megapixel photo about 12 times, at which even quality 20 scores above 0.99. Images over
 *  4 megapixels are averaged down by the smallest whole factor that brings them under 4 megapixels (for speed). */
export const closeFactor = (w: number, h: number) => Math.max(1, Math.ceil(Math.sqrt((w * h) / 4e6)));
/** Luma of an RGBA image, alpha on white, already down-sampled by f (default the paper's factor): what ssimPlane compares. Keeping
 *  this instead of the full image lets a tool compare many encodes of a large photo cheaply. */
export function lumaPlane(img: Rgba, f = factor(img.width, img.height)): { plane: Float32Array; width: number; height: number } {
  const [plane, width, height] = downsample(luma(img), img.width, img.height, f);
  return { plane, width, height };
}
/** SSIM of two planes that are already down-sampled (from lumaPlane): no further down-sampling. */
export function ssimPlane(x: Float32Array, y: Float32Array, W: number, H: number): number {
  if (x.length !== W * H || y.length !== W * H) throw new Error('SSIM needs two images of the same size.');
  if (W < 11 || H < 11) {
    // Too small for the window: one window over the whole image.
    let mx = 0, my = 0; for (let i = 0; i < x.length; i++) { mx += x[i]!; my += y[i]!; } mx /= x.length; my /= y.length;
    let vx = 0, vy = 0, cv = 0; for (let i = 0; i < x.length; i++) { vx += (x[i]! - mx) ** 2; vy += (y[i]! - my) ** 2; cv += (x[i]! - mx) * (y[i]! - my); }
    vx /= x.length; vy /= x.length; cv /= x.length;
    return ((2 * mx * my + C1) * (2 * cv + C2)) / ((mx * mx + my * my + C1) * (vx + vy + C2));
  }
  const n = W * H, X = Float64Array.from(x), Y = Float64Array.from(y);
  const xx = new Float64Array(n), yy = new Float64Array(n), xy = new Float64Array(n);
  for (let i = 0; i < n; i++) { xx[i] = X[i]! * X[i]!; yy[i] = Y[i]! * Y[i]!; xy[i] = X[i]! * Y[i]!; }
  const mx = blur(X, W, H), my = blur(Y, W, H), sxx = blur(xx, W, H), syy = blur(yy, W, H), sxy = blur(xy, W, H);
  let s = 0;
  for (let i = 0; i < mx.length; i++) {
    const ux = mx[i]!, uy = my[i]!, vx = sxx[i]! - ux * ux, vy = syy[i]! - uy * uy, cv = sxy[i]! - ux * uy;
    s += ((2 * ux * uy + C1) * (2 * cv + C2)) / ((ux * ux + uy * uy + C1) * (vx + vy + C2));
  }
  return s / mx.length;
}
const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;

/** SSIM of two RGBA images of the same size (on luma, alpha on white), at the paper's scale. */
export function ssim(a: Rgba, b: Rgba): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('SSIM needs two images of the same size.');
  return ssimLuma(luma(a), luma(b), a.width, a.height);
}
