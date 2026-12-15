// JSON to TypeScript (the demo's tool): infer one type from sample JSON. Fields missing from some items become optional,
// mixed values become unions, nested objects get their own interfaces. Output as TypeScript, zod or JSON Schema.
import { z } from 'zod';
import { MAX_TABLE_BYTES } from '@/lib/table';
import { jsonError } from '../json/tool';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_DEPTH = 200;
export type Field = { t: T; opt: boolean };
export type T =
  | { k: 'null' | 'string' | 'number' | 'boolean' | 'unknown' }
  | { k: 'arr'; of: T }
  | { k: 'obj'; f: Map<string, Field> }
  | { k: 'union'; ts: T[] };

export const SAMPLE = JSON.stringify([
  { id: 42, name: 'Aisha', email: 'aisha@example.com', phone: '+971 50 111 2233', address: { city: 'Dubai', zip: null }, tags: ['pdf', 'ats'], orders: [{ id: 'O-101', amount: 49, paid: true }] },
  { id: 43, name: 'Omar', email: 'omar@example.com', address: { city: 'Abu Dhabi', zip: '00000' }, tags: [], orders: [{ id: 'O-102', amount: 199, paid: false, coupon: 'WELCOME' }] },
], null, 2);

export const pascal = (s: string) => (s.replace(/[^A-Za-z0-9]+(.)?/g, (_, c?: string) => (c ? c.toUpperCase() : '')).replace(/^./, c => c.toUpperCase()) || 'Item').replace(/^\d/, '_$&');
export const sing = (s: string) => (/ies$/.test(s) ? s.slice(0, -3) + 'y' : /ses$/.test(s) ? s.slice(0, -2) : /s$/.test(s) && !/ss$/.test(s) ? s.slice(0, -1) : s + 'Item');
const keyOk = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) && k !== '__proto__' ? k : JSON.stringify(k));
/** In an object literal even a quoted "__proto__" sets the prototype; a computed key does not. */
const litKey = (k: string) => (k === '__proto__' ? '["__proto__"]' : keyOk(k));

export function infer(v: unknown, depth = 0): T {
  if (depth > MAX_DEPTH) throw new ToolError(`This JSON is nested more than ${MAX_DEPTH} levels deep.`);
  if (v === null) return { k: 'null' };
  if (Array.isArray(v)) return { k: 'arr', of: v.length ? v.map(x => infer(x, depth + 1)).reduce(mergeT) : { k: 'unknown' } };
  if (typeof v === 'object') return { k: 'obj', f: new Map(Object.entries(v).map(([k, x]) => [k, { t: infer(x, depth + 1), opt: false }])) };
  return { k: typeof v as 'string' | 'number' | 'boolean' };
}

export function mergeT(a: T, b: T): T {
  if (a.k === 'unknown') return b;
  if (b.k === 'unknown') return a;
  if (a.k === 'obj' && b.k === 'obj') {
    const f = new Map<string, Field>();
    for (const k of new Set([...a.f.keys(), ...b.f.keys()])) {
      const x = a.f.get(k), y = b.f.get(k);
      f.set(k, x && y ? { t: mergeT(x.t, y.t), opt: x.opt || y.opt } : { t: (x ?? y)!.t, opt: true });
    }
    return { k: 'obj', f };
  }
  if (a.k === 'arr' && b.k === 'arr') return { k: 'arr', of: mergeT(a.of, b.of) };
  if (a.k === b.k && a.k !== 'union') return a;
  const u: T[] = [];
  for (const m of [...(a.k === 'union' ? a.ts : [a]), ...(b.k === 'union' ? b.ts : [b])]) {
    const i = u.findIndex(x => x.k === m.k);
    if (i < 0) u.push(m); else u[i] = mergeT(u[i]!, m);
  }
  return u.length === 1 ? u[0]! : { k: 'union', ts: u };
}

export function toTS(t: T, root: string): string {
  const out: string[] = [], names = new Set<string>();
  const nm = (n: string) => { let x = pascal(n), i = 2; while (names.has(x)) x = pascal(n) + i++; names.add(x); return x; };
  const ty = (t: T, hint: string): string => {
    if (t.k === 'obj') {
      const n = nm(hint);
      const body = [...t.f].map(([k, f]) => `  ${keyOk(k)}${f.opt ? '?' : ''}: ${ty(f.t, k)};`);
      out.push(`export interface ${n} {\n${body.join('\n')}\n}`);
      return n;
    }
    if (t.k === 'arr') { const s = ty(t.of, sing(hint)); return t.of.k === 'union' ? `(${s})[]` : s + '[]'; }
    if (t.k === 'union') return t.ts.map(x => ty(x, hint)).join(' | ');
    return t.k;
  };
  // The alias name is taken first, so an object inside a top-level union or list is named Root2, not Root (found by the
  // correctness run: [1, "two", {…}] gave an interface and a type both called Root).
  const alias = t.k === 'obj' ? '' : pascal(root) + (t.k === 'arr' ? 'List' : '');
  if (alias) names.add(alias);
  const top = ty(t, root);
  if (alias) out.push(`export type ${alias} = ${top};`);
  return out.reverse().join('\n\n');
}

export function toZod(t: T, ind = ''): string {
  const n = ind + '  ';
  if (t.k === 'obj') return `z.object({\n${[...t.f].map(([k, f]) => `${n}${litKey(k)}: ${toZod(f.t, n)}${f.opt ? '.optional()' : ''},`).join('\n')}\n${ind}})`;
  if (t.k === 'arr') return `z.array(${toZod(t.of, ind)})`;
  if (t.k === 'union') return `z.union([${t.ts.map(x => toZod(x, ind)).join(', ')}])`;
  return `z.${t.k}()`;
}

export function toSchema(t: T): Record<string, unknown> {
  if (t.k === 'obj') return { type: 'object', properties: Object.fromEntries([...t.f].map(([k, f]) => [k, toSchema(f.t)])), required: [...t.f].filter(([, f]) => !f.opt).map(([k]) => k) };
  if (t.k === 'arr') return { type: 'array', items: toSchema(t.of) };
  if (t.k === 'union') return { anyOf: t.ts.map(toSchema) };
  return t.k === 'unknown' ? {} : { type: t.k };
}

export const VIEWS = ['ts', 'zod', 'schema'] as const;
export type View = (typeof VIEWS)[number];
export function generate(text: string, view: View, rootName = 'Root'): { out: string; items?: number } {
  if (!text.trim()) throw new ToolError('Paste or load some JSON.');
  let v: unknown;
  try { v = JSON.parse(text); } catch (e) { throw new ToolError(jsonError(text, e)); }
  const t = infer(v), root = pascal(rootName || 'Root'), rt = t.k === 'arr' ? t.of : t;
  const out = view === 'ts' ? toTS(rt, root)
    : view === 'zod' ? `import { z } from "zod";\n\nexport const ${root}Schema = ${toZod(rt)};\n\nexport type ${root} = z.infer<typeof ${root}Schema>;`
    : JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: root, ...toSchema(rt) }, null, 2);
  return Array.isArray(v) ? { out, items: v.length } : { out };
}

export const Options = z.object({
  view: z.enum(VIEWS).default('ts'),
  root: z.string().max(100).default('Root'),
  text: z.string().max(MAX_TABLE_BYTES).optional(),
}).strict();
export type Options = z.input<typeof Options>;

export const json2ts: ToolDef<Options> = {
  id: 'json2ts',
  engines: [],
  accepts: ['.json', '.txt', 'application/json', 'text/plain'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const r = generate(files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? ''), o.view, o.root);
    const name = o.view === 'schema' ? 'schema.json' : 'types.ts';
    return { files: [{ name, type: o.view === 'schema' ? 'application/json' : 'text/plain', bytes: new TextEncoder().encode(r.out) }], message: r.items !== undefined ? `Merged ${r.items} items into one type.` : 'Done.' };
  },
};
