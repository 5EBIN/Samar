// Pre- and post-processing for the background remover (group 11 part 3). Written for this project; pure functions, no
// library, so the same code runs in the worker and in the tests. The steps follow the model's own recipe as rembg (MIT)
// documents it for U²-Net: squash the photo to S×S, scale by its brightest value, ImageNet mean and spread, NCHW floats;
// then the mask min–max stretched and enlarged back to the photo's size. Only the numbers come from there, not code.
//
// STANDING RULE (Sebin, 2026-12-15): no model ever scores, ranks or compares layouts or design candidates. This model only
// reads pixels of the user's own photo to make its cut-out.

export const MEAN = [0.485, 0.456, 0.406] as const;
export const STD = [0.229, 0.224, 0.225] as const;

/** Box-average (area) resample of one channel set: good when shrinking, bilinear when enlarging. RGBA in, RGB floats 0..255 out. */
export function resizeRgb(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H * 3);
  const sx = w / W, sy = h / H;
  if (sx >= 1 && sy >= 1) {
    for (let Y = 0; Y < H; Y++) {
      const y0 = Y * sy, y1 = y0 + sy;
      for (let X = 0; X < W; X++) {
        const x0 = X * sx, x1 = x0 + sx;
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = Math.floor(y0); y < Math.min(h, Math.ceil(y1)); y++) {
          const wy = Math.min(y + 1, y1) - Math.max(y, y0);
          for (let x = Math.floor(x0); x < Math.min(w, Math.ceil(x1)); x++) {
            const k = wy * (Math.min(x + 1, x1) - Math.max(x, x0)), i = (y * w + x) * 4;
            r += rgba[i]! * k; g += rgba[i + 1]! * k; b += rgba[i + 2]! * k; n += k;
          }
        }
        const o = (Y * W + X) * 3;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
      }
    }
    return out;
  }
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.max(0, Math.min(h - 1, (Y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let X = 0; X < W; X++) {
      const fx = Math.max(0, Math.min(w - 1, (X + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const a = rgba[(y0 * w + x0) * 4 + c]!, b = rgba[(y0 * w + x1) * 4 + c]!, d = rgba[(y1 * w + x0) * 4 + c]!, e = rgba[(y1 * w + x1) * 4 + c]!;
        out[(Y * W + X) * 3 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
      }
    }
  }
  return out;
}

/** The model's input: [1, 3, S, S] floats, scaled by the brightest value, then mean and spread per channel. */
export function toTensor(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, S: number): Float32Array {
  const rgb = resizeRgb(rgba, w, h, S, S);
  let max = 1e-6;
  for (let i = 0; i < rgb.length; i++) if (rgb[i]! > max) max = rgb[i]!;
  const out = new Float32Array(3 * S * S), plane = S * S;
  for (let p = 0; p < plane; p++) for (let c = 0; c < 3; c++) out[c * plane + p] = (rgb[p * 3 + c]! / max - MEAN[c]!) / STD[c]!;
  return out;
}

/** The model's S×S output stretched to 0..1 and enlarged (bilinear) to w×h as 0..255 alpha. */
export function toAlpha(pred: Float32Array, S: number, w: number, h: number): Uint8Array {
  let mi = Infinity, ma = -Infinity;
  for (let i = 0; i < S * S; i++) { const v = pred[i]!; if (v < mi) mi = v; if (v > ma) ma = v; }
  const span = ma - mi > 1e-9 ? ma - mi : 1;
  const out = new Uint8Array(w * h), s = S / w, t = S / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(S - 1, (y + 0.5) * t - 0.5)), y0 = Math.floor(fy), y1 = Math.min(S - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(S - 1, (x + 0.5) * s - 0.5)), x0 = Math.floor(fx), x1 = Math.min(S - 1, x0 + 1), tx = fx - x0;
      const v = ((pred[y0 * S + x0]! * (1 - tx) + pred[y0 * S + x1]! * tx) * (1 - ty) + (pred[y1 * S + x0]! * (1 - tx) + pred[y1 * S + x1]! * tx) * ty - mi) / span;
      out[y * w + x] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
  }
  return out;
}

/** A copy of the photo with the mask as its alpha (an already transparent pixel stays transparent). */
export function cutOut(rgba: Uint8Array | Uint8ClampedArray, alpha: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba);
  for (let p = 0; p < alpha.length; p++) out[p * 4 + 3] = Math.min(out[p * 4 + 3]!, alpha[p]!);
  return out;
}

/** Overlap of two masks (pixels over half), for tests and the quality report. */
export function iou(a: Uint8Array, b: Uint8Array): number {
  let both = 0, either = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i]! > 127, y = b[i]! > 127; if (x && y) both++; if (x || y) either++; }
  return either ? both / either : 1;
}
