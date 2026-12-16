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

/** Person mode (MediaPipe Selfie Segmentation): [1, S, S, 3] floats, RGB in 0..1, pixels interleaved, as its model card
 *  says ("Channels order: RGB with values in [0.0, 1.0]"). The photo is squashed to S×S, as for u2netp. */
export function toTensorPerson(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, S: number): Float32Array {
  const rgb = resizeRgb(rgba, w, h, S, S);
  for (let i = 0; i < rgb.length; i++) rgb[i] = rgb[i]! / 255;
  return rgb;
}

/** The model's S×S output enlarged (bilinear) to w×h as 0..255 alpha. u2netp's output is stretched to 0..1 first
 *  (rembg's recipe); the person model's is already a probability, so `stretch` is false there and a photo with no
 *  person stays empty instead of having its noise stretched into a mask. */
export function toAlpha(pred: Float32Array, S: number, w: number, h: number, stretch = true): Uint8Array {
  let mi = Infinity, ma = -Infinity;
  for (let i = 0; i < S * S; i++) { const v = pred[i]!; if (v < mi) mi = v; if (v > ma) ma = v; }
  if (!stretch) { mi = 0; ma = 1; }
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

// ---- Touch-ups (Sebin, item 2, 2026-12-15): a keep/erase brush and an edge-softness slider, applied to the mask.

/** One brush dab in image pixels: keep paints the subject back in, erase takes it out. */
export type Stroke = { x: number; y: number; r: number; keep: boolean };
/** Edge softness, 0..10: 0 makes the edges crisp, 1 leaves the model's edges as they are, more blurs them by that many pixels. */
export const SOFT_MAX = 10;
export const SOFT_DEFAULT = 1;

/** Paints the dabs into a copy of the mask, in order (a later dab wins). */
export function paint(alpha: Uint8Array, w: number, h: number, strokes: readonly Stroke[]): Uint8Array {
  const out = new Uint8Array(alpha);
  for (const s of strokes) {
    const r = Math.max(0.5, s.r), v = s.keep ? 255 : 0, r2 = r * r;
    const x0 = Math.max(0, Math.floor(s.x - r)), x1 = Math.min(w - 1, Math.ceil(s.x + r));
    const y0 = Math.max(0, Math.floor(s.y - r)), y1 = Math.min(h - 1, Math.ceil(s.y + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - s.x, dy = y + 0.5 - s.y;
      if (dx * dx + dy * dy <= r2) out[y * w + x] = v;
    }
  }
  return out;
}

/** One pass of a box blur of radius r along rows (step 1) or columns (step w), with edge pixels repeated. */
function boxPass(src: Uint8Array, dst: Uint8Array, w: number, h: number, r: number, rows: boolean) {
  const n = rows ? w : h, lines = rows ? h : w, step = rows ? 1 : w, d = 2 * r + 1;
  for (let l = 0; l < lines; l++) {
    const base = rows ? l * w : l;
    const at = (i: number) => src[base + Math.max(0, Math.min(n - 1, i)) * step]!;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < n; i++) {
      dst[base + i * step] = Math.round(sum / d);
      sum += at(i + r + 1) - at(i - r);
    }
  }
}

/** Applies the edge-softness setting to a mask (see SOFT_MAX). Returns a new mask. */
export function soften(alpha: Uint8Array, w: number, h: number, soft: number): Uint8Array {
  const s = Math.max(0, Math.min(SOFT_MAX, Math.round(soft)));
  if (s === 1) return new Uint8Array(alpha);
  if (s === 0) return alpha.map(a => Math.max(0, Math.min(255, Math.round(((a - 64) * 255) / 128))));
  // Two box passes each way approximate a Gaussian; the radius grows with the setting.
  const r = s - 1, a = new Uint8Array(alpha), b = new Uint8Array(alpha.length);
  for (let k = 0; k < 2; k++) { boxPass(a, b, w, h, r, true); boxPass(b, a, w, h, r, false); }
  return a;
}

/** The share of pixels mostly kept (alpha over half). */
export function keptShare(alpha: Uint8Array): number {
  let k = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i]! > 127) k++;
  return alpha.length ? k / alpha.length : 0;
}

/** The final mask: brush dabs first, so they get the same edges, then the softness. */
export const finalMask = (alpha: Uint8Array, w: number, h: number, strokes: readonly Stroke[], soft: number) =>
  soften(strokes.length ? paint(alpha, w, h, strokes) : alpha, w, h, soft);
