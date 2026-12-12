// JSON formatter (the demo's tool): validate, pretty-print or minify, optionally sorting keys. Errors give the line and
// column. Numbers keep their exact source text where the browser supports JSON.rawJSON, so 12345678901234567890 or
// 1.50 are not rounded or rewritten by formatting (the demo rounded them).
import { z } from 'zod';
import { MAX_TABLE_BYTES } from '@/lib/table';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_DEPTH = 1000;
export const SAMPLE = '{"tool":"compress-pdf","engine":"pdf-lib","runtime":"wasm","sizes":{"before":2480133,"after":611204},"uploaded":false,"tags":["pdf","local"]}';

type Raw = { rawJSON: string };
const J = JSON as unknown as { rawJSON?: (s: string) => Raw; isRawJSON?: (v: unknown) => boolean };
export const keepsNumbers = () => typeof J.rawJSON === 'function';
const isRaw = (v: unknown) => !!J.isRawJSON?.(v);

/** Offset of the first syntax error in text, or -1 if it is valid JSON. Iterative, so deep nesting can't overflow. */
export function locateJsonError(t: string): number {
  let i = 0, mode: 'value' | 'key' | 'after' = 'value';
  const st: string[] = [];
  const ws = () => { while (i < t.length && ' \t\n\r'.includes(t[i]!)) i++; };
  const str = () => {
    i++;
    for (;;) {
      const c = t[i];
      if (c === undefined || c < ' ') return false;
      if (c === '"') { i++; return true; }
      if (c !== '\\') { i++; continue; }
      const n = t[i + 1];
      if (n !== undefined && '"\\/bfnrt'.includes(n)) i += 2;
      else if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(t.slice(i + 2, i + 6))) i += 6;
      else { i++; return false; }
    }
  };
  const num = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  for (;;) {
    ws();
    const c = t[i];
    if (mode === 'value') {
      if (c === '{' || c === '[') { st.push(c); i++; ws(); if (t[i] === (c === '{' ? '}' : ']')) { i++; st.pop(); mode = 'after'; } else mode = c === '{' ? 'key' : 'value'; continue; }
      if (c === '"') { if (!str()) return i; mode = 'after'; continue; }
      const lit = ['true', 'false', 'null'].find(w => t.startsWith(w, i));
      if (lit) { i += lit.length; mode = 'after'; continue; }
      num.lastIndex = i;
      const m = num.exec(t);
      if (!m || !m[0]) return i;
      i += m[0].length; mode = 'after'; continue;
    }
    if (mode === 'key') {
      if (c !== '"' || !str()) return i;
      ws();
      if (t[i] !== ':') return i;
      i++; mode = 'value'; continue;
    }
    const top = st[st.length - 1];
    if (!top) return i < t.length ? i : -1;
    if (c === ',') { i++; mode = top === '{' ? 'key' : 'value'; continue; }
    if (c === (top === '{' ? '}' : ']')) { i++; st.pop(); continue; }
    return i;
  }
}

/** Turn a JSON.parse error into one message with a line and column, whichever browser wrote it. */
export function jsonError(text: string, e: unknown): string {
  let m = e instanceof Error ? e.message : String(e);
  let pos: number | undefined;
  let lc: [number, number] | undefined;
  const p = /\s*(?:in JSON )?at position (\d+)(?:\s*\(line \d+ column \d+\))?/.exec(m);
  if (p) { pos = +p[1]!; m = m.replace(p[0], ''); }
  const ff = /^JSON\.parse: (.*) at line (\d+) column (\d+) of the JSON data$/.exec(m);
  if (ff) { m = ff[1]!; lc = [+ff[2]!, +ff[3]!]; }
  m = m.replace(/^JSON Parse error: /, '').replace(/, "[\s\S]*" is not valid JSON$/, '');
  if (pos === undefined && !lc) { const at = locateJsonError(text); if (at >= 0) pos = at; }
  if (pos !== undefined) { const pre = text.slice(0, pos).split('\n'); lc = [pre.length, pre[pre.length - 1]!.length + 1]; }
  m = m.charAt(0).toUpperCase() + m.slice(1);
  return lc ? `${m} (line ${lc[0]}, column ${lc[1]})` : m;
}

export function parseJson(text: string): unknown {
  if (!text.trim()) throw new ToolError('Paste or load some JSON.');
  try {
    return keepsNumbers() ? JSON.parse(text, (_k, v: unknown, c?: { source?: string }) => (typeof v === 'number' && c?.source ? J.rawJSON!(c.source) : v)) : JSON.parse(text);
  } catch (e) { throw new ToolError(jsonError(text, e)); }
}

/** Keys (in objects, at any depth) and depth, counted without recursion. Throws past MAX_DEPTH. */
export function stats(o: unknown): { keys: number; depth: number } {
  let keys = 0, depth = 0;
  const stack: [unknown, number][] = [[o, 0]];
  while (stack.length) {
    const [x, l] = stack.pop()!;
    if (l > depth) depth = l;
    if (depth > MAX_DEPTH) throw new ToolError(`This JSON is nested more than ${MAX_DEPTH} levels deep.`);
    if (x && typeof x === 'object' && !isRaw(x)) {
      const arr = Array.isArray(x);
      for (const v of Object.values(x)) { if (!arr) keys++; stack.push([v, l + 1]); }
    }
  }
  return { keys, depth };
}

export const sortKeys = (o: unknown): unknown =>
  Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' && !isRaw(o) ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sortKeys((o as Record<string, unknown>)[k])])) : o;

export const INDENTS = ['2', '4', 'tab'] as const;
export type Indent = (typeof INDENTS)[number];
export function formatJson(text: string, o: { minify?: boolean; indent?: Indent; sort?: boolean } = {}) {
  let v = parseJson(text);
  const s = stats(v);
  if (o.sort) v = sortKeys(v);
  const out = o.minify ? JSON.stringify(v) : JSON.stringify(v, null, o.indent === 'tab' ? '\t' : o.indent === '4' ? 4 : 2);
  return { text: out, ...s };
}

export const Options = z.object({
  minify: z.boolean().default(false),
  indent: z.enum(INDENTS).default('2'),
  sort: z.boolean().default(false),
  text: z.string().max(MAX_TABLE_BYTES).optional(),
}).strict();
export type Options = z.input<typeof Options>;

export const json: ToolDef<Options> = {
  id: 'json',
  engines: [],
  accepts: ['.json', '.txt', 'application/json', 'text/plain'],
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const r = formatJson(files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? ''), o);
    const bytes = new TextEncoder().encode(r.text);
    return { files: [{ name: 'data.json', type: 'application/json', bytes }], message: `Valid JSON: ${r.keys} keys, depth ${r.depth}.`, stats: { keys: r.keys, depth: r.depth, bytes: bytes.length } };
  },
};
