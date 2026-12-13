// NPS, CSAT and CES from a survey export, with textbook 95% intervals (normal approximation).
// NPS = % promoters (9–10) − % detractors (0–6); its standard error is √((p + d − (p − d)²) / n).
// CSAT = % answering 4–5 of 5, CES = % answering 5–7 of 7; standard error of a proportion √(q(1 − q) / n).
import { z } from 'zod';
import { rowsToCsv } from '@/lib/csv';
import { loadTable, TABLE_ACCEPT, MAX_TABLE_BYTES, type Table } from '@/lib/table';
import { checkInput, ToolError, type ToolDef } from '../types';

export type Metric = 'nps' | 'csat' | 'ces';
export const RANGE: Record<Metric, [number, number]> = { nps: [0, 10], csat: [1, 5], ces: [1, 7] };
export const NAME: Record<Metric, string> = { nps: 'NPS', csat: 'CSAT', ces: 'CES' };
const Z95 = 1.96;

export type Score = { n: number; score: number; ci: number; parts: [number, number, number]; mean?: number; max?: number };

export function calc(vals: number[], m: Metric): Score | null {
  const n = vals.length;
  if (!n) return null;
  if (m === 'nps') {
    const p = vals.filter(v => v >= 9).length / n, d = vals.filter(v => v <= 6).length / n;
    return { n, score: 100 * (p - d), ci: 100 * Z95 * Math.sqrt(Math.max(0, p + d - (p - d) ** 2) / n), parts: [p, 1 - p - d, d] };
  }
  const top = m === 'csat' ? 4 : 5, max = m === 'csat' ? 5 : 7;
  const q = vals.filter(v => v >= top).length / n, mean = vals.reduce((a, b) => a + b, 0) / n;
  return { n, score: 100 * q, ci: 100 * Z95 * Math.sqrt(q * (1 - q) / n), mean, max, parts: [q, 0, 1 - q] };
}
/** NPS shows a sign and stays within ±100; CSAT and CES are percentages within 0–100. */
export function fmt(m: Metric, x: number): string {
  if (m === 'nps') { const v = Math.round(Math.max(-100, Math.min(100, x))); return (v > 0 ? '+' : '') + v; }
  return Math.round(Math.max(0, Math.min(100, x))) + '%';
}
export const interval = (m: Metric, s: Score) => `${fmt(m, s.score - s.ci)} to ${fmt(m, s.score + s.ci)}`;

export const Options = z.object({ metric: z.enum(['nps', 'csat', 'ces']), col: z.number().int().min(0), seg: z.number().int().min(-1) }).strict();
export type Options = z.infer<typeof Options>;
export type Report = { total: Score | null; skipped: number; segments: [string, Score][]; label: string; numeric: number; offScale: number; fitsNps: boolean };

/** Sebin, 2026-12-13: CSAT and CES still skip off-scale values (as the demo does), but warn when more than half of the
 *  column's numbers are outside the chosen scale, and say so when they all fit the 0–10 NPS scale. */
export function scaleWarning(r: Report, m: Metric): string | null {
  if (m === 'nps' || !r.numeric || r.offScale * 2 <= r.numeric) return null;
  const [lo, hi] = RANGE[m];
  return `Most values in this column are outside ${lo}–${hi}.${r.fitsNps ? ' This looks like a 0–10 (NPS) column.' : ''}`;
}

/** Scores one column of the table, overall and split by another column. Blank and out-of-range cells are skipped. */
export function report(t: Table, o: Options): Report {
  if (o.col >= t.h.length || o.seg >= t.h.length) throw new ToolError('Pick a column that is in the file.');
  const [lo, hi] = RANGE[o.metric];
  const ok: [number, string][] = [];
  let numeric = 0, offScale = 0, fitsNps = true;
  for (const r of t.rows) {
    const cell = (r[o.col] ?? '').trim(), v = cell === '' ? NaN : Number(cell);
    if (!Number.isFinite(v)) continue;
    numeric++;
    if (!(Number.isInteger(v) && v >= 0 && v <= 10)) fitsNps = false;
    if (v >= lo && v <= hi) ok.push([v, o.seg >= 0 ? r[o.seg] || '(blank)' : 'All']);
    else offScale++;
  }
  const g = new Map<string, number[]>();
  for (const [v, k] of ok) { if (!g.has(k)) g.set(k, []); g.get(k)!.push(v); }
  const segments = [...g].map(([k, v]) => [k, calc(v, o.metric)!] as [string, Score]).sort((a, b) => b[1].score - a[1].score);
  return { total: calc(ok.map(x => x[0]), o.metric), skipped: t.rows.length - ok.length, segments, label: o.seg >= 0 ? t.h[o.seg]! : 'Group', numeric, offScale, fitsNps };
}
export const note = (n: number) => n < 100 ? 'Under about 100 responses the interval is wide; treat small differences between segments as noise.' : 'Segments whose intervals overlap may not really differ.';

export const nps: ToolDef<Options> = {
  id: 'nps',
  engines: ['fflate'],
  accepts: TABLE_ACCEPT,
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a survey file.');
    const r = report(await loadTable(ctx, f), o), name = NAME[o.metric];
    if (!r.total) { const [lo, hi] = RANGE[o.metric]; throw new ToolError(`No values between ${lo} and ${hi} in that column. Pick another column or metric.`); }
    const rows = [[r.label, 'n', name, '95% low', '95% high'], ...r.segments.map(([k, s]) => [k, String(s.n), fmt(o.metric, s.score), fmt(o.metric, s.score - s.ci), fmt(o.metric, s.score + s.ci)])];
    return {
      files: [{ name: `${o.metric}-by-segment.csv`, type: 'text/csv', bytes: new TextEncoder().encode('\uFEFF' + rowsToCsv(rows)) }],
      message: `${name} ${fmt(o.metric, r.total.score)} from ${r.total.n} responses${r.skipped ? `, ${r.skipped} skipped` : ''}.${scaleWarning(r, o.metric) ? ` ${scaleWarning(r, o.metric)}` : ''}`,
      stats: { n: r.total.n, score: r.total.score, ci: r.total.ci, skipped: r.skipped },
    };
  },
};
