// Scoring for the Phase 4 gate runs, kept free of browser code so it is unit-tested in Node.

/** Word error rate: word-level edit distance over the reference length, after lower-casing and dropping punctuation. */
export function wer(reference: string, hypothesis: string): number {
  const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}'\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const r = norm(reference), h = norm(hypothesis);
  if (!r.length) return h.length ? 1 : 0;
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const cur = [i];
    for (let j = 1; j <= h.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.round(prev[h.length]! / r.length * 1000) / 1000;
}

/** Pass marks for the gate. Sebin decides on enabling from the recorded numbers; these only stop a clearly broken run. */
export const PASS = { bgremoveIou: 0.9, sttWer: 0.15 } as const;

/** Share of pixels on which the cut-out (alpha > 127) and the true mask (> 127) agree, over their union. */
export function iou(alpha: ArrayLike<number>, truth: ArrayLike<number>): number {
  if (alpha.length !== truth.length) throw new Error(`mask sizes differ: ${alpha.length} and ${truth.length}`);
  let inter = 0, union = 0;
  for (let i = 0; i < alpha.length; i++) { const a = alpha[i]! > 127, b = truth[i]! > 127; if (a && b) inter++; if (a || b) union++; }
  return union ? Math.round(inter / union * 1000) / 1000 : 1;
}
