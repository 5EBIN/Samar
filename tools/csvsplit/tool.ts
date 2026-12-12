// Split a large CSV (the demo's tool, with HANDOFF #35's production parts): by row count or by a column's value,
// the header in every part. The file is read as a stream, so it never has to fit in memory as text; each part is
// built as a Blob from small pieces. Every saved cell gets the formula guard (DUET security check 7).
import { z } from 'zod';
import { csvDelim, rowsToCsv } from '@/lib/csv';
import { CsvRecords } from '@/lib/csv-stream';
import { MAX_TABLE_BYTES } from '@/lib/table';
import { baseName } from '@/core/format';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_STREAM_BYTES = 8 * 1024 ** 3;   // the page reads up to 8 GB as a stream
export const MAX_ZIP_BYTES = 512 * 1024 ** 2;    // "Save all as ZIP" builds the archive in memory
export const MAX_GROUPS = 1000;
const PIECE = 4 * 1024 * 1024;

export const SplitOpts = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('n'), n: z.number().int().min(1).max(10_000_000).default(1000) }).strict(),
  z.object({ mode: z.literal('col'), col: z.string().max(500) }).strict(),
]);
export type SplitOpts = z.input<typeof SplitOpts>;
export type Part = { key: string; rows: number; blob: Blob };
export type Split = { header: string[]; rows: number; parts: Part[] };

class PartWriter {
  pieces: BlobPart[] = []; buf: string[] = []; size = 0; rows = 0;
  constructor(public key: string, head: string) { this.add(head); this.rows = 0; }
  add(line: string) {
    this.buf.push(line); this.size += line.length; this.rows++;
    if (this.size >= PIECE) this.flush();
  }
  flush() { if (this.buf.length) { this.pieces.push(new Blob(this.buf, { type: 'text/csv' })); this.buf = []; this.size = 0; } }
  done(): Part { this.flush(); return { key: this.key, rows: this.rows, blob: new Blob(this.pieces, { type: 'text/csv' }) }; }
}

/** Splits CSV text chunks into parts. Blank lines are skipped; the delimiter is guessed from the first line. */
export async function splitCsv(chunks: AsyncIterable<string> | Iterable<string>, opts: SplitOpts, onRows?: (n: number) => void): Promise<Split> {
  const o = SplitOpts.parse(opts);
  let rec: CsvRecords | null = null, header: string[] | null = null, head = '', ci = -1, rows = 0;
  const done: Part[] = [];
  let cur: PartWriter | null = null;
  const groups = new Map<string, PartWriter>();
  const take = (r: string[]) => {
    if (!r.some(c => c.trim())) return;
    if (!header) {
      header = r; head = rowsToCsv([r]);
      if (o.mode === 'col') { ci = o.col ? r.indexOf(o.col) : 0; if (ci < 0) throw new ToolError(`There is no column called ${o.col}.`); } // no column picked yet: the first
      return;
    }
    rows++;
    const line = rowsToCsv([r]);
    if (o.mode === 'n') {
      if (!cur) cur = new PartWriter(`part-${done.length + 1}`, head);
      cur.add(line);
      if (cur.rows >= o.n) { done.push(cur.done()); cur = null; }
    } else {
      const k = (r[ci] ?? '').trim() || 'blank';
      let g = groups.get(k);
      if (!g) {
        if (groups.size >= MAX_GROUPS) throw new ToolError(`That column has more than ${MAX_GROUPS.toLocaleString('en')} different values. Pick a column with fewer, or split by row count.`);
        g = new PartWriter(k, head); groups.set(k, g);
      }
      g.add(line);
    }
    if (onRows && rows % 50_000 === 0) onRows(rows);
  };
  for await (let t of chunks) {
    if (!rec) { t = t.replace(/^﻿/, ''); rec = new CsvRecords(csvDelim(t)); }
    for (const r of rec.push(t)) take(r);
  }
  for (const r of rec?.end() ?? []) take(r);
  if (cur) done.push((cur as PartWriter).done());
  for (const g of groups.values()) done.push(g.done());
  return { header: header ?? [], rows, parts: done };
}

/** File names for the parts: the file's name, then the part's key made safe; repeated names get -2, -3. */
export function partNames(file: string, parts: Pick<Part, 'key'>[]): string[] {
  const used = new Map<string, number>();
  return parts.map(p => {
    const b = `${baseName(file)}-${p.key.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(0, 80) || 'blank'}`;
    const n = (used.get(b) ?? 0) + 1;
    used.set(b, n);
    return `${n === 1 ? b : `${b}-${n}`}.csv`;
  });
}

export const csvsplit: ToolDef<SplitOpts> = {
  id: 'csvsplit',
  engines: ['fflate'],
  accepts: ['.csv', '.tsv', '.txt', 'text/csv', 'text/plain', 'text/tab-separated-values'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: SplitOpts as z.ZodType<SplitOpts>,
  async pipeline(ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const f = files[0];
    if (!f) throw new ToolError('Drop a CSV to split it.');
    const s = await splitCsv([new TextDecoder().decode(f.bytes)], opts);
    if (!s.header.length) throw new ToolError('The file is empty.');
    const names = partNames(f.name, s.parts);
    const out = await Promise.all(s.parts.map(async (p, i) => ({ name: names[i]!, type: 'text/csv', bytes: new Uint8Array(await p.blob.arrayBuffer()) })));
    const zip = await ctx.run('fflate', { op: 'zip', files: Object.fromEntries(out.map(x => [x.name, x.bytes])), level: 6 });
    return {
      files: [{ name: `${baseName(f.name)}-parts.zip`, type: 'application/zip', bytes: zip.bytes! }],
      message: `${s.rows.toLocaleString('en')} rows split into ${s.parts.length.toLocaleString('en')} parts.`,
      stats: { rows: s.rows, parts: s.parts.length, columns: s.header.length },
    };
  },
};
