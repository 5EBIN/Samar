// Diff checker (the demo's tool): line-by-line differences, optionally ignoring spacing. The demo ran a full LCS table
// and quietly cut both texts at 1,500 lines; this uses Myers' O((N+M)·D) algorithm after trimming the shared start and
// end, so long files compare whole. Within each changed block, removed lines come before added ones.
import { z } from 'zod';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_BYTES = 20 * 1048576;
export const MAX_LINES = 200_000;
export const MAX_EDITS = 4000;
export type Op = ' ' | '-' | '+';
export type DiffLine = [Op, string];

export const SAMPLE_A = 'You are a helpful assistant.\nSummarise the text in 5 bullets.\nUse simple words.\nEnd with a question.';
export const SAMPLE_B = 'You are a senior editor.\nSummarise the text in 3 bullets.\nUse simple words.\nKeep it under 80 words.\nEnd with a question.';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
export const splitLines = (t: string) => t.split(/\r?\n/);

/** Myers' shortest edit script over a[lo..] and b[lo..] (already trimmed), as ops. */
function myers(a: string[], b: string[]): Op[] {
  const n = a.length, m = b.length, max = n + m, off = max + 1;
  if (!n) return Array<Op>(m).fill('+');
  if (!m) return Array<Op>(n).fill('-');
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max; d++) {
    if (d > MAX_EDITS) throw new ToolError(`These texts differ in more than ${MAX_EDITS.toLocaleString('en')} lines, too many to compare line by line.`);
    trace.push(v.slice(off - d, off + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? v[off + k + 1]! : v[off + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    if (found >= 0) break;
  }
  const ops: Op[] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const t = trace[d]!, at = (k: number) => t[k + d]!;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const pk = down ? k + 1 : k - 1, px = at(pk), py = px - pk;
    while (x > px + (down ? 0 : 1) && y > py + (down ? 1 : 0)) { ops.push(' '); x--; y--; }
    ops.push(down ? '+' : '-');
    x = px; y = py;
  }
  while (x > 0 && y > 0) { ops.push(' '); x--; y--; }
  return ops.reverse();
}

/** Line diff of two texts. Equal lines are shown as in the changed text. */
export function diffLines(ta: string, tb: string, ignoreSpace = false): DiffLine[] {
  const a = splitLines(ta), b = splitLines(tb);
  if (a.length > MAX_LINES || b.length > MAX_LINES) throw new ToolError(`Each text can have up to ${MAX_LINES.toLocaleString('en')} lines.`);
  const ka = ignoreSpace ? a.map(norm) : a, kb = ignoreSpace ? b.map(norm) : b;
  let lo = 0;
  while (lo < a.length && lo < b.length && ka[lo] === kb[lo]) lo++;
  let ea = a.length, eb = b.length;
  while (ea > lo && eb > lo && ka[ea - 1] === kb[eb - 1]) { ea--; eb--; }
  const ops = myers(ka.slice(lo, ea), kb.slice(lo, eb));
  const out: DiffLine[] = [];
  for (let i = 0; i < lo; i++) out.push([' ', b[i]!]);
  let i = lo, j = lo, del: DiffLine[] = [], add: DiffLine[] = [];
  const flush = () => { out.push(...del, ...add); del = []; add = []; };
  for (const op of ops) {
    if (op === ' ') { flush(); out.push([' ', b[j]!]); i++; j++; }
    else if (op === '-') del.push(['-', a[i++]!]);
    else add.push(['+', b[j++]!]);
  }
  flush();
  for (let k = eb; k < b.length; k++) out.push([' ', b[k]!]);
  return out;
}

export const count = (d: DiffLine[]) => ({ added: d.filter(l => l[0] === '+').length, removed: d.filter(l => l[0] === '-').length });
export const diffText = (d: DiffLine[], changesOnly = false) => d.filter(l => !changesOnly || l[0] !== ' ').map(([o, s]) => (o === ' ' ? '  ' : o + ' ') + s).join('\n') + '\n';

export const Options = z.object({
  a: z.string().max(MAX_BYTES).optional(),
  b: z.string().max(MAX_BYTES).optional(),
  ignoreSpace: z.boolean().default(false),
  changesOnly: z.boolean().default(false),
}).strict();
export type Options = z.input<typeof Options>;

export const diff: ToolDef<Options> = {
  id: 'diff',
  engines: [],
  accepts: ['text/*', '.txt', '.md', '.csv', '.json', '.js', '.ts', '.py', '.html', '.css', '.xml', '.yml', '.yaml'],
  limits: { maxBytes: 2 * MAX_BYTES, maxFiles: 2 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    if (files.length === 1) throw new ToolError('Add two files to compare.');
    const td = new TextDecoder();
    const [a, b] = files.length === 2 ? [td.decode(files[0]!.bytes), td.decode(files[1]!.bytes)] : [o.a ?? '', o.b ?? ''];
    const d = diffLines(a, b, o.ignoreSpace);
    const c = count(d);
    return {
      files: [{ name: 'diff.txt', type: 'text/plain', bytes: new TextEncoder().encode(diffText(d, o.changesOnly)) }],
      message: c.added || c.removed ? `${c.added} added, ${c.removed} removed.` : 'No differences.',
      stats: c,
    };
  },
};
