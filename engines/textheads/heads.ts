// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text. These heads read one piece of the user's own text and nothing else.
//
// Text heads (Sebin, interim upgrade Part 1): one multinomial logistic head per task over features.ts, trained in
// scripts/sitegen/heads_train.py and stored as int8 weights (one scale per class) for the columns the L1 fit uses.
// Probabilities are temperature-scaled (T per head); below the head's `sure` the answer is "unsure" and the caller
// falls back to asking the user.
import { z } from 'zod';
import { DIM, features } from './features';

const HeadJson = z.object({
  name: z.string(), classes: z.array(z.string()).min(2).max(32),
  /** Column indices, delta-coded (first is index + 1 from -1). */
  cols: z.array(z.number().int().min(1)),
  /** int8, classes × cols, row by row, base64. */
  q: z.string(), scale: z.array(z.number()), b: z.array(z.number()), T: z.number().positive(), sure: z.number().min(0).max(1),
}).strict();
export const HeadsJson = z.object({ written: z.string(), features: z.object({ dim: z.literal(DIM) }).passthrough() }).catchall(z.unknown());

export type TextHead = { name: string; classes: string[]; cols: Int32Array; w: Float32Array; b: Float32Array; T: number; sure: number };

function b64(s: string): Int8Array {
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
}

export function loadTextHead(j: unknown): TextHead {
  const h = HeadJson.parse(j), n = h.classes.length;
  const cols = new Int32Array(h.cols.length);
  let c = -1; h.cols.forEach((d, i) => { c += d; cols[i] = c; });
  if (c >= DIM) throw new Error(`${h.name}: column ${c} is outside the features`);
  const q = b64(h.q);
  if (q.length !== n * cols.length || h.scale.length !== n || h.b.length !== n) throw new Error(`${h.name}: weights do not match the classes`);
  const w = new Float32Array(q.length);
  for (let k = 0; k < n; k++) for (let i = 0; i < cols.length; i++) w[k * cols.length + i] = q[k * cols.length + i]! * h.scale[k]!;
  return { name: h.name, classes: h.classes, cols, w, b: Float32Array.from(h.b), T: h.T, sure: h.sure };
}

/** Temperature-scaled class probabilities; `allow` limits the classes and renormalises. */
export function predictText(h: TextHead, text: string, vec: ArrayLike<number>, allow?: readonly string[]): { label: string; p: number; probs: Record<string, number> } {
  const f = features(text, vec), n = h.classes.length, m = h.cols.length;
  const x = new Float64Array(m);
  for (let i = 0; i < m; i++) x[i] = f.get(h.cols[i]!) ?? 0;
  const z = h.classes.map((c, k) => {
    if (allow && !allow.includes(c)) return -Infinity;
    let s = h.b[k]!; const o = k * m;
    for (let i = 0; i < m; i++) if (x[i]) s += h.w[o + i]! * x[i]!;
    return s / h.T;
  });
  const top = Math.max(...z), e = z.map(v => (v === -Infinity ? 0 : Math.exp(v - top))), t = e.reduce((a, v) => a + v, 0);
  let best = 0; for (let k = 1; k < n; k++) if (z[k]! > z[best]!) best = k;
  return { label: h.classes[best]!, p: e[best]! / t, probs: Object.fromEntries(h.classes.map((c, k) => [c, e[k]! / t])) };
}
