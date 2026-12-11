// CSV viewer and cleaner: preview, trim spaces, drop empty and duplicate rows, save as CSV or JSON (the demo's tool).
import { z } from 'zod';
import { csvDelim, rowsToCsv } from '@/lib/csv';
import { MAX_TABLE_BYTES, parseDelimited } from '@/lib/table';
import { baseName } from '@/core/format';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const SAMPLE = 'name,city,role,email\n Aisha Rahman ,Dubai,Engineer,aisha@example.com\nOmar Khan,Abu Dhabi,"Designer, UX",omar@example.com\nPriya Nair,Kochi,Analyst,priya@example.com\n Aisha Rahman ,Dubai,Engineer,aisha@example.com\n,,,\nLi Wei,Singapore,PM,li@example.com';

export const Clean = z.object({ trim: z.boolean().default(true), dedupe: z.boolean().default(true), empty: z.boolean().default(true) }).strict();
export type Clean = z.input<typeof Clean>;

/** Rows after the chosen fixes, and how many rows they removed. Duplicates are compared after trimming when trim is on. */
export function clean(text: string, opts: Clean = {}) {
  const o = Clean.parse(opts);
  let rows = parseDelimited(text.replace(/^﻿/, ''), csvDelim(text));
  const n0 = rows.length;
  if (o.trim) rows = rows.map(r => r.map(c => c.trim()));
  if (o.empty) rows = rows.filter(r => r.some(c => c.trim()));
  if (o.dedupe) { const seen = new Set<string>(); rows = rows.filter(r => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; }); }
  return { rows, removed: n0 - rows.length };
}

/** Header names made unique (a repeated name gets _2, _3, …) and blank ones named, so no JSON key overwrites another. */
export function jsonKeys(h: string[]): string[] {
  const used = new Map<string, number>();
  return h.map((x, i) => {
    const base = x.trim() || `column_${i + 1}`;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
}
/** Data rows as a JSON list of objects keyed by the header row (values stay text). */
export function toJson(rows: string[][]): string {
  const [h, ...b] = rows;
  if (!h) return '[]';
  const keys = jsonKeys(h);
  return JSON.stringify(b.map(r => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? '']))), null, 2);
}

export const Options = Clean.extend({ csv: z.string().max(MAX_TABLE_BYTES).optional() }).strict();
export type Options = z.input<typeof Options>;

export const csv: ToolDef<Options> = {
  id: 'csv',
  engines: [],
  accepts: ['.csv', '.tsv', '.txt', 'text/csv', 'text/plain', 'text/tab-separated-values'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const { csv: text, ...o } = Options.parse(opts);
    const f = files[0];
    const raw = f ? new TextDecoder().decode(f.bytes) : (text ?? '');
    const { rows, removed } = clean(raw, o);
    if (!rows.length) throw new ToolError('No rows to save.');
    const name = f ? baseName(f.name) : 'clean';
    return {
      files: [
        { name: `${name}.csv`, type: 'text/csv', bytes: new TextEncoder().encode(rowsToCsv(rows)) },
        { name: `${name}.json`, type: 'application/json', bytes: new TextEncoder().encode(toJson(rows)) },
      ],
      message: `${Math.max(0, rows.length - 1).toLocaleString('en')} rows kept, ${removed.toLocaleString('en')} removed.`,
      stats: { rows: Math.max(0, rows.length - 1), removed, columns: rows[0]?.length ?? 0 },
    };
  },
};
