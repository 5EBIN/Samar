// Merge CSV files (the demo's tool): stack many files into one, matching columns by name, with an optional
// source-file column and duplicate removal.
import { z } from 'zod';
import { rowsToCsv, sampleOrders } from '@/lib/csv';
import { MAX_TABLE_BYTES, rowsOf } from '@/lib/table';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MergeOpts = z.object({ source: z.boolean().default(true), dedupe: z.boolean().default(false) }).strict();
export type MergeOpts = z.input<typeof MergeOpts>;
export type Merged = { rows: string[][]; files: number; columns: number; body: number; duplicates: number };

/** Columns are the union of every header, in first-seen order; a file without a header row is skipped.
 *  Duplicates are compared without the source column, so the same row in two files counts once. */
export function mergeCsv(inputs: [name: string, text: string][], opts: MergeOpts = {}): Merged {
  const o = MergeOpts.parse(opts);
  const all = inputs.map(([n, t]) => [n, rowsOf(t)] as const);
  const cols = [...new Set(all.flatMap(([, r]) => r[0] ?? []))];
  let body: string[][] = [];
  for (const [n, [h, ...b]] of all) {
    if (!h) continue;
    const at = cols.map(c => h.indexOf(c));
    for (const r of b) body.push([...at.map(i => (i < 0 ? '' : r[i] ?? '')), ...(o.source ? [n] : [])]);
  }
  const before = body.length;
  if (o.dedupe) {
    const seen = new Set<string>();
    body = body.filter(r => { const k = JSON.stringify(o.source ? r.slice(0, -1) : r); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  return { rows: [[...cols, ...(o.source ? ['source_file'] : [])], ...body], files: inputs.length, columns: cols.length, body: body.length, duplicates: before - body.length };
}

/** The demo's three sample files: January and February share columns; March adds a notes column and repeats a row. */
export function sampleFiles(): [string, string][] {
  const t = sampleOrders(30).split('\n');
  return [
    ['jan.csv', t.slice(0, 11).join('\n')],
    ['feb.csv', [t[0], ...t.slice(11, 21)].join('\n')],
    ['mar.csv', [t[0] + ',notes', ...t.slice(21, 31).map(l => l + ',')].join('\n') + '\n' + t[25] + ',dup'],
  ];
}

export const csvmerge: ToolDef<MergeOpts> = {
  id: 'csvmerge',
  engines: [],
  accepts: ['.csv', '.tsv', '.txt', 'text/csv', 'text/plain', 'text/tab-separated-values'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 100 },
  optionsSchema: MergeOpts as z.ZodType<MergeOpts>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    if (files.length < 2) throw new ToolError('Add two or more CSV files.');
    const m = mergeCsv(files.map(f => [f.name, new TextDecoder().decode(f.bytes)]), opts);
    if (!m.columns) throw new ToolError('None of the files has a header row.');
    return {
      files: [{ name: 'merged.csv', type: 'text/csv', bytes: new TextEncoder().encode(rowsToCsv(m.rows)) }],
      message: `${m.files} files merged into ${m.body.toLocaleString('en')} rows${m.duplicates ? `, ${m.duplicates} duplicates removed` : ''}.`,
      stats: { files: m.files, columns: m.columns, rows: m.body, duplicates: m.duplicates },
    };
  },
};

/** The file list after a drop: the sample files are replaced by the user's files, never added to (Sebin, 2026-12-13);
 * the user's own files are added to. */
export const addFiles = <T>(cur: T[], isSample: boolean, dropped: T[]): T[] => (isSample ? [...dropped] : [...cur, ...dropped]);
