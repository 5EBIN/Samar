// JSON ↔ CSV (the demo's tool). JSON → CSV flattens nested objects into dotted columns (address.city); lists of plain
// values are joined with "; ", lists of objects get an index (items.0.sku). CSV → JSON makes one object per row and,
// when asked, turns plain numbers and true/false into JSON numbers and booleans.
import { z } from 'zod';
import { rowsToCsv } from '@/lib/csv';
import { MAX_TABLE_BYTES, rowsOf } from '@/lib/table';
import { isPlainNumber } from '@/lib/xlsx';
import { jsonKeys } from '../csv/tool';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_DEPTH = 64;
export const SAMPLE_JSON = JSON.stringify([
  { id: 1, name: 'Aisha', address: { city: 'Dubai', country: 'AE' }, tags: ['pdf', 'images'], active: true },
  { id: 2, name: 'Omar', address: { city: 'Abu Dhabi', country: 'AE' }, tags: ['ats'], active: false },
  { id: 3, name: 'Priya', address: { city: 'Kochi', country: 'IN' }, tags: [], active: true },
], null, 2);

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
/** One record's dotted paths and values, in the order they appear. A Map, so keys like __proto__ are plain keys. */
export function flatten(o: Json, prefix = '', out = new Map<string, string>(), depth = 0): Map<string, string> {
  if (depth > MAX_DEPTH) throw new ToolError(`This JSON is nested more than ${MAX_DEPTH} levels deep.`);
  if (Array.isArray(o)) {
    if (o.every(v => v === null || typeof v !== 'object')) out.set(prefix, o.map(v => String(v ?? '')).join('; '));
    else o.forEach((v, i) => flatten(v, prefix + '.' + i, out, depth + 1));
  } else if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) flatten(v, prefix ? prefix + '.' + k : k, out, depth + 1);
  } else out.set(prefix, String(o ?? ''));
  return out;
}

/** JSON text (a list of records, or one record) to rows with a header of every path seen. */
export function jsonToRows(text: string): string[][] {
  let d: Json;
  try { d = JSON.parse(text) as Json; } catch (e) { throw new ToolError(`That is not valid JSON: ${e instanceof Error ? e.message : ''}`.trim()); }
  const list = Array.isArray(d) ? d : [d];
  const flat = list.map(o => flatten(o));
  const keys = [...new Set(flat.flatMap(f => [...f.keys()]))];
  return [keys, ...flat.map(f => keys.map(k => f.get(k) ?? ''))];
}

/** A cell's JSON value when types are detected: plain numbers (no leading zero, under 16 characters) and true/false. */
export const typed = (v: string): string | number | boolean => (isPlainNumber(v) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v);
export function csvToJson(text: string, detect = true): string {
  const [h, ...b] = rowsOf(text);
  if (!h) return '[]';
  const keys = jsonKeys(h);
  return JSON.stringify(b.map(r => Object.fromEntries(keys.map((k, i) => [k, detect ? typed(r[i] ?? '') : (r[i] ?? '')]))), null, 2);
}

export const Options = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('j2c'), text: z.string().max(MAX_TABLE_BYTES).optional() }).strict(),
  z.object({ mode: z.literal('c2j'), text: z.string().max(MAX_TABLE_BYTES).optional(), detect: z.boolean().default(true) }).strict(),
]);
export type Options = z.input<typeof Options>;

export const jsoncsv: ToolDef<Options> = {
  id: 'jsoncsv',
  engines: [],
  accepts: ['.json', '.csv', '.tsv', '.txt', 'application/json', 'text/csv', 'text/plain'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    const text = f ? new TextDecoder().decode(f.bytes) : (o.text ?? '');
    if (!text.trim()) throw new ToolError(o.mode === 'j2c' ? 'Paste or load some JSON.' : 'Paste or load some CSV.');
    if (o.mode === 'j2c') {
      const rows = jsonToRows(text);
      return { files: [{ name: 'data.csv', type: 'text/csv', bytes: new TextEncoder().encode(rowsToCsv(rows)) }], message: `${rows.length - 1} rows, ${rows[0]!.length} columns.`, stats: { rows: rows.length - 1, columns: rows[0]!.length } };
    }
    const out = csvToJson(text, o.detect);
    const n = (JSON.parse(out) as unknown[]).length;
    return { files: [{ name: 'data.json', type: 'application/json', bytes: new TextEncoder().encode(out) }], message: `${n} records.`, stats: { records: n } };
  },
};
