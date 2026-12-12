// Join two CSVs (the demo's tool): bring the lookup file's columns into the main file wherever the key matches, like
// VLOOKUP or a SQL join. Keys are compared after trimming spaces. A key that matches several lookup rows gives one result
// row each, as a SQL join does. Blank keys never match (the demo matched blank to blank).
import { z } from 'zod';
import { rowsToCsv } from '@/lib/csv';
import { MAX_TABLE_BYTES, rowsOf } from '@/lib/table';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_RESULT_ROWS = 1_000_000;
export const JOIN_TYPES = ['left', 'inner', 'anti'] as const;
export type JoinType = (typeof JOIN_TYPES)[number];

/** The demo's key choice: keep the previous pick if the header still has it, else the first column both files share, else the first. */
export function pickKey(header: string[], other: string[], prev = ''): string {
  return header.includes(prev) ? prev : (header.find(c => other.includes(c)) ?? header[0] ?? '');
}

export interface Joined { rows: string[][]; main: number; matched: number; unmatched: number; result: number }
export function joinRows(left: string[][], right: string[][], type: JoinType, keyL: string, keyR: string): Joined {
  const [hl, ...bl] = left, [hr, ...br] = right;
  if (!hl || !hr) throw new ToolError('Add both files.');
  const il = hl.indexOf(keyL), ir = hr.indexOf(keyR);
  if (il < 0) throw new ToolError(`The main file has no column called ${keyL}.`);
  if (ir < 0) throw new ToolError(`The lookup file has no column called ${keyR}.`);
  const rc = hr.map((_, i) => i).filter(i => i !== ir);
  const idx = new Map<string, string[][]>();
  for (const r of br) {
    const k = (r[ir] ?? '').trim();
    if (!k) continue;
    const list = idx.get(k);
    if (list) list.push(r); else idx.set(k, [r]);
  }
  let matched = 0, unmatched = 0;
  const res: string[][] = [];
  const add = (r: string[]) => { if (res.length >= MAX_RESULT_ROWS) throw new ToolError(`The join makes more than ${MAX_RESULT_ROWS.toLocaleString('en')} rows. Check that the key columns are right.`); res.push(r); };
  for (const r of bl) {
    const k = (r[il] ?? '').trim();
    const hit = k ? idx.get(k) : undefined;
    if (hit) {
      matched++;
      if (type !== 'anti') for (const h of hit) add([...r, ...rc.map(i => h[i] ?? '')]);
    } else {
      unmatched++;
      if (type === 'left') add([...r, ...rc.map(() => '')]);
      else if (type === 'anti') add(r);
    }
  }
  const header = type === 'anti' ? hl : [...hl, ...rc.map(i => (hl.includes(hr[i]!) ? `${hr[i]} (lookup)` : hr[i]!))];
  return { rows: [header, ...res], main: bl.length, matched, unmatched, result: res.length };
}

export const Options = z.object({
  type: z.enum(JOIN_TYPES).default('left'),
  keyL: z.string().max(1000).optional(),
  keyR: z.string().max(1000).optional(),
  main: z.string().max(MAX_TABLE_BYTES).optional(),
  lookup: z.string().max(MAX_TABLE_BYTES).optional(),
}).strict();
export type Options = z.input<typeof Options>;

export const csvjoin: ToolDef<Options> = {
  id: 'csvjoin',
  engines: [],
  accepts: ['.csv', '.tsv', '.txt', 'text/csv', 'text/plain', 'text/tab-separated-values'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 2 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const dec = (i: number, t?: string) => (files[i] ? new TextDecoder().decode(files[i]!.bytes) : (t ?? ''));
    const L = rowsOf(dec(0, o.main)), R = rowsOf(dec(1, o.lookup));
    const keyL = o.keyL ?? pickKey(L[0] ?? [], R[0] ?? []), keyR = o.keyR ?? pickKey(R[0] ?? [], L[0] ?? []);
    const j = joinRows(L, R, o.type, keyL, keyR);
    return {
      files: [{ name: 'joined.csv', type: 'text/csv', bytes: new TextEncoder().encode(rowsToCsv(j.rows)) }],
      message: `${j.matched} of ${j.main} main rows matched; ${j.result} rows in the result.`,
      stats: { main: j.main, matched: j.matched, unmatched: j.unmatched, rows: j.result },
    };
  },
};
