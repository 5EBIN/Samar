// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text. These heads read one piece of the user's own text and nothing else.
//
// A small softmax (multinomial logistic-regression) head over blink-8M sentence vectors, as Model2Vec's classifier
// does (Sebin, item 1, 2026-12-15): weights trained offline on Localkit's own labelled dev examples
// (scripts/sitegen/heads.train.ts) and shipped as JSON. Inference is one matrix multiply and a softmax.
import { z } from 'zod';

export const HeadJson = z.object({
  name: z.string(),
  model: z.literal('blink-8M'),
  classes: z.array(z.string()).min(2).max(16),
  dim: z.number().int().min(8).max(1024),
  /** classes × dim, row by row. */
  w: z.array(z.number()),
  b: z.array(z.number()),
  /** The lowest top probability that counts as sure, chosen on cross-validated dev predictions. */
  sure: z.number().min(0).max(1),
}).strict().refine(h => h.w.length === h.classes.length * h.dim && h.b.length === h.classes.length, 'weights do not match the classes');
export type HeadJson = z.infer<typeof HeadJson>;

export type Head = { name: string; classes: string[]; dim: number; w: Float32Array; b: Float32Array; sure: number };
export function loadHead(j: unknown): Head {
  const h = HeadJson.parse(j);
  return { name: h.name, classes: h.classes, dim: h.dim, w: Float32Array.from(h.w), b: Float32Array.from(h.b), sure: h.sure };
}

/** Reads a[i], throwing if it is missing, so a bad index or a short vector fails loudly instead of giving NaN. */
function at(a: ArrayLike<number>, i: number): number {
  const x = a[i];
  if (x === undefined) throw new RangeError(`index ${i} is outside the array (length ${a.length})`);
  return x;
}

/** Class probabilities for one vector. `allow` limits the classes (a site without a FAQ page) and renormalises. */
export function predict(h: Head, v: Float32Array, allow?: readonly string[]): { label: string; p: number; probs: Record<string, number> } {
  if (v.length !== h.dim) throw new Error('The vector does not match the head.');
  const z = h.classes.map((c, k) => {
    if (allow && !allow.includes(c)) return -Infinity;
    let s = at(h.b, k); const o = k * h.dim;
    for (let i = 0; i < h.dim; i++) s += at(h.w, o + i) * at(v, i);
    return s;
  });
  const m = Math.max(...z), e = z.map(x => (x === -Infinity ? 0 : Math.exp(x - m))), t = e.reduce((a, b) => a + b, 0);
  const probs = Object.fromEntries(h.classes.map((c, k) => [c, at(e, k) / t]));
  let best = 0; for (let k = 1; k < z.length; k++) if (at(z, k) > at(z, best)) best = k;
  const label = h.classes[best];
  if (label === undefined) throw new Error('The head has no classes.');
  return { label, p: at(e, best) / t, probs };
}

// ---- Training (offline only; deterministic: zero start, full-batch gradient descent, fixed steps).
export type Example = { v: Float32Array; y: number };
/** Fits weights by gradient descent on the mean cross-entropy plus lambda × |w|². Features are scaled by `scale` first,
 *  because sentence vectors have unit length and the logits would otherwise stay small. */
export function train(xs: Example[], classes: number, dim: number, o: { lambda: number; steps?: number; lr?: number; scale?: number }) {
  // A vector of the wrong length or a label outside the classes is a real possibility (a changed model or class list),
  // so check every example before training instead of asserting.
  for (const [n, x] of xs.entries()) {
    if (x.v.length !== dim) throw new Error(`example ${n}: vector length ${x.v.length}, expected ${dim}`);
    if (!Number.isInteger(x.y) || x.y < 0 || x.y >= classes) throw new Error(`example ${n}: label ${x.y} is not a class index`);
  }
  const steps = o.steps ?? 600, lr = o.lr ?? 0.5, sc = o.scale ?? 8;
  const w = new Float64Array(classes * dim), b = new Float64Array(classes);
  const gw = new Float64Array(classes * dim), gb = new Float64Array(classes), z = new Float64Array(classes);
  // Classes weighted by inverse frequency, so a class with fewer examples counts as much.
  const count = new Float64Array(classes); for (const x of xs) count[x.y] = at(count, x.y) + 1;
  const cw = Float64Array.from(count, n => (n ? xs.length / (classes * n) : 0));
  for (let s = 0; s < steps; s++) {
    gw.fill(0); gb.fill(0);
    for (const x of xs) {
      let m = -Infinity;
      for (let k = 0; k < classes; k++) { let t = at(b, k); const off = k * dim; for (let i = 0; i < dim; i++) t += at(w, off + i) * at(x.v, i) * sc; z[k] = t; if (t > m) m = t; }
      let tot = 0; for (let k = 0; k < classes; k++) { const e = Math.exp(at(z, k) - m); z[k] = e; tot += e; }
      const wy = at(cw, x.y);
      for (let k = 0; k < classes; k++) {
        const g = (at(z, k) / tot - (k === x.y ? 1 : 0)) * wy; gb[k] = at(gb, k) + g; const off = k * dim;
        for (let i = 0; i < dim; i++) gw[off + i] = at(gw, off + i) + g * at(x.v, i) * sc;
      }
    }
    for (let j = 0; j < w.length; j++) { const wj = at(w, j); w[j] = wj - lr * (at(gw, j) / xs.length + 2 * o.lambda * wj); }
    for (let k = 0; k < classes; k++) b[k] = at(b, k) - lr * at(gb, k) / xs.length;
  }
  // Fold the scale into the weights so inference needs none.
  return { w: Array.from(w, x => x * sc), b: Array.from(b) };
}
