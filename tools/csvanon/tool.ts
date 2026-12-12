// Anonymise a CSV (the demo's tool). Each column is kept, pseudonymised (the same value always becomes the same
// "Person 004" or user004@example.invalid within the file), hashed (SHA-256 of a per-visit random salt plus the value,
// first 12 hex digits), masked or removed. The salt is made fresh for each visit and never stored.
import { z } from 'zod';
import { rowsToCsv } from '@/lib/csv';
import { MAX_TABLE_BYTES, rowsOf } from '@/lib/table';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MODES = [['keep', 'Keep'], ['pseudo', 'Pseudonym'], ['hash', 'Hash'], ['mask', 'Mask'], ['drop', 'Remove']] as const;
export type Mode = (typeof MODES)[number][0];
const MODE_IDS = MODES.map(m => m[0]) as [Mode, ...Mode[]];

/** The demo's first guess for a column, from its name. */
export const guess = (h: string): Mode => (/mail|name/i.test(h) ? 'pseudo' : /phone|mobile|tel/i.test(h) ? 'mask' : /id$/i.test(h) ? 'hash' : 'keep');

/** Emails keep the first letter and the domain; values with 5+ digits keep the last 2 digits; other text keeps each word's first letter. */
export function mask(v: string): string {
  if (v.includes('@')) return v.replace(/^(.).*(@.*)$/, '$1***$2');
  if (v.replace(/\D/g, '').length >= 5) return v.replace(/\d(?=(?:\D*\d){2})/g, '•');
  return v.replace(/\B\w/g, '•');
}

export const newSalt = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');

export async function anonymise(rows: string[][], modes: ReadonlyMap<string, Mode>, salt: string): Promise<string[][]> {
  const [h, ...b] = rows;
  if (!h) return [];
  const mode = (c: string) => modes.get(c) ?? guess(c);
  if (h.some(c => mode(c) === 'hash') && !globalThis.crypto?.subtle) throw new ToolError('Hashing needs a secure page (https). Choose another option for those columns.');
  const keep = h.map((c, i) => (mode(c) !== 'drop' ? i : -1)).filter(i => i >= 0);
  const seen = h.map(() => new Map<string, string>());
  const enc = new TextEncoder();
  const out: string[][] = [keep.map(i => h[i]!)];
  for (const r of b) {
    const row: string[] = [];
    for (const i of keep) {
      const v = r[i] ?? '', m = mode(h[i]!), memo = seen[i]!;
      if (!v || m === 'keep') { row.push(v); continue; }
      let x = memo.get(v);
      if (x === undefined) {
        if (m === 'pseudo') {
          const n = String(memo.size + 1).padStart(3, '0');
          x = /mail/i.test(h[i]!) ? `user${n}@example.invalid` : `Person ${n}`;
        } else if (m === 'hash') {
          const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(salt + v)));
          x = [...d.slice(0, 6)].map(c => c.toString(16).padStart(2, '0')).join('');
        } else x = mask(v);
        memo.set(v, x);
      }
      row.push(x);
    }
    out.push(row);
  }
  return out;
}

export const Options = z.object({
  columns: z.record(z.string().max(1000), z.enum(MODE_IDS)).optional(),
  salt: z.string().regex(/^[0-9a-f]{16,64}$/, 'The salt must be 16 to 64 lower-case hex digits.').optional(),
  text: z.string().max(MAX_TABLE_BYTES).optional(),
}).strict();
export type Options = z.input<typeof Options>;

export const csvanon: ToolDef<Options> = {
  id: 'csvanon',
  engines: [],
  accepts: ['.csv', '.tsv', '.txt', 'text/csv', 'text/plain', 'text/tab-separated-values'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const rows = rowsOf(files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? ''));
    if (!rows[0]) throw new ToolError('Paste or load some CSV.');
    const modes = new Map(Object.entries(o.columns ?? {}));
    const out = await anonymise(rows, modes, o.salt ?? newSalt());
    const removed = rows[0].length - out[0]!.length;
    return {
      files: [{ name: 'anonymised.csv', type: 'text/csv', bytes: new TextEncoder().encode(rowsToCsv(out)) }],
      message: `${out.length - 1} rows anonymised${removed ? `, ${removed} column${removed === 1 ? '' : 's'} removed` : ''}.`,
      stats: { rows: out.length - 1, columns: out[0]!.length, removed },
    };
  },
};
