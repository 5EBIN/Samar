// Sample size for a proportion (Cochran): n₀ = z²·p(1 − p) / e², with the finite-population correction
// n = n₀ / (1 + (n₀ − 1) / N). Invitations = n ÷ response rate. The margin of error for a sample you already have is
// z·√(p(1 − p) / n), times √((N − n) / (N − 1)) for a known population.
import { z } from 'zod';
import { type ToolDef } from '../types';

export const Z = { '90': 1.645, '95': 1.96, '99': 2.576 } as const;
export const Options = z.object({
  confidence: z.enum(['90', '95', '99']),
  margin: z.number().min(0.1).max(50), // ± percentage points
  population: z.number().int().min(0).max(1e12), // 0 = large or unknown
  share: z.number().min(1).max(99), // expected %
  rate: z.number().min(1).max(100), // response rate %
  have: z.number().int().min(1).max(1e9),
}).strict();
export type Options = z.infer<typeof Options>;
export const DEFAULTS: Options = { confidence: '95', margin: 5, population: 0, share: 50, rate: 20, have: 250 };

/** The demo's reading of the form: a blank or zero field falls back to its default, and the share stays within 1–99%. */
export function fromForm(f: { confidence: string; margin: string; population: string; share: string; rate: string; have: string }): Options {
  const num = (s: string) => { const v = Number(s); return Number.isFinite(v) ? v : 0; };
  return Options.parse({
    confidence: f.confidence in Z ? f.confidence : '95',
    margin: Math.min(50, Math.max(0.1, num(f.margin) || 5)),
    population: Math.min(1e12, Math.max(0, Math.floor(num(f.population)))),
    share: Math.min(99, Math.max(1, num(f.share) || 50)),
    rate: Math.min(100, Math.max(1, num(f.rate) || 20)),
    have: Math.min(1e9, Math.max(1, Math.floor(num(f.have)) || 1)),
  });
}

export type Result = { needed: number; invite: number; margin: number };
export function compute(o: Options): Result {
  const z = Z[o.confidence], e = o.margin / 100, N = o.population, p = o.share / 100, rr = o.rate / 100;
  const n0 = z * z * p * (1 - p) / (e * e), needed = Math.ceil(N ? n0 / (1 + (n0 - 1) / N) : n0);
  const fpc = N > 1 ? Math.sqrt(Math.max(0, (N - o.have) / (N - 1))) : 1;
  return { needed, invite: Math.ceil(needed / rr), margin: z * Math.sqrt(p * (1 - p) / o.have) * fpc * 100 };
}
export function explain(o: Options, r: Result): string {
  return `With ${r.needed.toLocaleString('en')} responses, a result of ${o.share.toFixed(0)}% means the true value is within ±${o.margin.toFixed(1)} points, ${o.confidence}% of the time${o.population ? `, for a population of ${o.population.toLocaleString('en')}` : ''}. This assumes a random sample; self-selected responses can be biased whatever the size.`;
}

export const samplesize: ToolDef<Options> = {
  id: 'samplesize',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, files, opts) {
    if (files.length) throw new Error('This calculator takes no files.');
    const o = Options.parse(opts), r = compute(o);
    return { files: [], message: explain(o, r), stats: { ...r } };
  },
};
