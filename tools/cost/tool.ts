// LLM cost calculator: the demo's cost tool. No price list is built in (HANDOFF §6.2): the user enters prices per 1M tokens.
import { z } from 'zod';
import { ToolError, type ToolDef } from '../types';

const Price = z.number().finite().min(0).max(1e6);
export const Row = z.tuple([z.string().max(80), Price, Price]);
export type Row = z.infer<typeof Row>;
export const MAX_ROWS = 20;
export const EXAMPLE_ROWS: Row[] = [['Option A', 1, 4], ['Option B', 3, 15], ['Option C', 0.3, 1.2]];
export const Usage = z.object({
  input: z.number().finite().min(0).max(1e9),
  output: z.number().finite().min(0).max(1e9),
  calls: z.number().finite().min(0).max(1e9),
  days: z.number().finite().min(1).max(31),
}).strict();
export type Usage = z.infer<typeof Usage>;
export const DEFAULT_USAGE: Usage = { input: 1200, output: 350, calls: 2000, days: 30 };

/** Monthly cost of one row: (input tokens × input price + output tokens × output price) ÷ 1M × calls a day × days. */
export const monthly = (r: Row, u: Usage) => (u.input * r[1] + u.output * r[2]) / 1e6 * u.calls * u.days;
/** Rows with their monthly cost, cheapest first; ties keep the entered order. */
export const ranked = (rows: readonly Row[], u: Usage) => rows.map((r, i) => ({ r, i, cost: monthly(r, u) })).sort((a, b) => a.cost - b.cost || a.i - b.i);
export const money = (v: number) => '$' + v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const label = (r: Row) => r[0].trim() || 'Unnamed';

export function headline(rows: readonly Row[], u: Usage) {
  const r = ranked(rows, u);
  if (!r.length) return '';
  const a = r[0]!, z = r[r.length - 1]!;
  return r.length > 1 ? `${label(a.r)} costs about ${money(a.cost)} a month; ${label(z.r)} about ${money(z.cost)}` : `About ${money(a.cost)} a month`;
}

/** Rows saved in this browser, if they are valid; otherwise the examples. */
export function parseSaved(raw: string | null): Row[] {
  try {
    const v = z.array(Row).min(1).max(MAX_ROWS).safeParse(JSON.parse(raw ?? 'null'));
    return v.success ? v.data : EXAMPLE_ROWS.map(r => [...r] as Row);
  } catch { return EXAMPLE_ROWS.map(r => [...r] as Row); }
}

export const Options = z.object({ rows: z.array(Row).max(MAX_ROWS), usage: Usage }).strict();
export type Options = z.infer<typeof Options>;

export const cost: ToolDef<Options> = {
  id: 'cost',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, _files, opts) {
    const p = Options.safeParse(opts);
    if (!p.success) throw new ToolError('Prices and usage must be numbers of zero or more, with 1 to 31 days.');
    const { rows, usage } = p.data;
    if (!rows.length) throw new ToolError('Add at least one option.');
    return { files: [], message: headline(rows, usage) + '.', stats: Object.fromEntries(ranked(rows, usage).map(x => [label(x.r), x.cost])) };
  },
};
