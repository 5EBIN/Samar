// JSON schema to prompt: the demo's schema tool. Builds a structured-output prompt and an example skeleton from a
// JSON Schema. Local $refs (#/$defs/…, #/definitions/…) are followed; a ref that repeats or goes deeper than MAX_DEPTH
// is named, not expanded, so a hostile schema cannot make the page loop.
import { z } from 'zod';
import { errorText } from '@/core/run';
import { ToolError, type ToolDef } from '../types';

export const MAX_CHARS = 200_000;
export const MAX_DEPTH = 12;
export const MAX_FIELDS = 2_000;

type S = Record<string, unknown>;
const isObj = (v: unknown): v is S => !!v && typeof v === 'object' && !Array.isArray(v);

export const SAMPLE = JSON.stringify({
  title: 'Resume', type: 'object', required: ['name', 'email', 'skills'],
  properties: {
    name: { type: 'string' }, email: { type: 'string', description: 'work email' }, skills: { type: 'array', items: { type: 'string' } },
    experience: { type: 'array', items: { type: 'object', properties: { company: { type: 'string' }, role: { type: 'string' }, years: { type: 'number' } } } },
  },
}, null, 2);

class Walker {
  fields = 0;
  constructor(private root: S) {}

  /** Follows a local $ref; returns the target, or a note when it cannot or should not be followed. */
  deref(s: S, seen: readonly string[]): { s: S; seen: readonly string[] } | { note: string } {
    const ref = s.$ref;
    if (typeof ref !== 'string') return { s, seen };
    if (seen.includes(ref)) return { note: `repeats ${ref.split('/').pop()}` };
    const m = /^#\/(\$defs|definitions)\/([^/]+)$/.exec(ref);
    const target = m ? (this.root[m[1]!] as S | undefined)?.[decodeURIComponent(m[2]!)] : undefined;
    if (!isObj(target)) return { note: `see ${ref}` };
    return { s: target, seen: [...seen, ref] };
  }

  typeName(s: S, seen: readonly string[], depth: number): string {
    if (depth > MAX_DEPTH) return 'nested too deep';
    const d = this.deref(s, seen);
    if ('note' in d) return d.note;
    const t = d.s;
    if (Array.isArray(t.enum)) return 'one of ' + t.enum.slice(0, 20).map(v => JSON.stringify(v)).join(', ') + (t.enum.length > 20 ? ', …' : '');
    if ('const' in t) return `always ${JSON.stringify(t.const)}`;
    const alts = (t.anyOf ?? t.oneOf) as unknown;
    if (Array.isArray(alts)) return alts.filter(isObj).map(a => this.typeName(a, d.seen, depth + 1)).join(' or ');
    const ty = t.type ?? (isObj(t.properties) ? 'object' : undefined);
    const base = Array.isArray(ty) ? ty.map(String).join(' or ') : typeof ty === 'string' ? ty : 'any';
    if (base === 'array' && isObj(t.items)) return `array of ${this.typeName(t.items, d.seen, depth + 1)}`;
    return base + (typeof t.format === 'string' ? ` (${t.format})` : '');
  }

  lines(s: S, path: string, seen: readonly string[], depth: number): string[] {
    if (depth > MAX_DEPTH) return [];
    const d = this.deref(s, seen);
    if ('note' in d) return [];
    const props = d.s.properties;
    if (!isObj(props)) return [];
    const req = Array.isArray(d.s.required) ? d.s.required : [];
    return Object.entries(props).flatMap(([k, v]) => {
      if (!isObj(v)) return [];
      if (++this.fields > MAX_FIELDS) throw new ToolError(`That schema has more than ${MAX_FIELDS.toLocaleString('en')} fields.`);
      const p = path ? `${path}.${k}` : k;
      const dv = this.deref(v, d.seen);
      const desc = 'note' in dv ? '' : typeof dv.s.description === 'string' ? ` — ${dv.s.description.replace(/\s+/g, ' ').trim()}` : '';
      const line = `- ${p}: ${this.typeName(v, d.seen, depth + 1)}${req.includes(k) ? ' (required)' : ''}${desc}`;
      if ('note' in dv) return [line];
      const items = dv.s.items;
      return [line, ...this.lines(v, p, d.seen, depth + 1), ...(isObj(items) ? this.lines(items, `${p}[]`, dv.seen, depth + 1) : [])];
    });
  }

  example(s: S, seen: readonly string[], depth: number): unknown {
    if (depth > MAX_DEPTH) return null;
    const d = this.deref(s, seen);
    if ('note' in d) return null;
    const t = d.s;
    if ('const' in t) return t.const;
    if (Array.isArray(t.enum) && t.enum.length) return t.enum[0];
    const alts = (t.anyOf ?? t.oneOf) as unknown;
    if (Array.isArray(alts)) { const first = alts.find(isObj); return first ? this.example(first, d.seen, depth + 1) : null; }
    const raw = t.type ?? (isObj(t.properties) ? 'object' : undefined);
    const ty = Array.isArray(raw) ? raw.find(x => x !== 'null') ?? 'null' : raw;
    if (ty === 'object') return Object.fromEntries(Object.entries(isObj(t.properties) ? t.properties : {}).filter(([, v]) => isObj(v)).map(([k, v]) => [k, this.example(v as S, d.seen, depth + 1)]));
    if (ty === 'array') return [isObj(t.items) ? this.example(t.items, d.seen, depth + 1) : null];
    if (ty === 'number' || ty === 'integer') return 0;
    if (ty === 'boolean') return false;
    if (ty === 'null') return null;
    return '…';
  }
}

export function parseSchema(text: string): S {
  if (text.length > MAX_CHARS) throw new ToolError(`That schema is longer than ${MAX_CHARS.toLocaleString('en')} characters.`);
  let v: unknown;
  try { v = JSON.parse(text); } catch (e) { throw new ToolError(`That is not valid JSON: ${errorText(e)}`); }
  if (!isObj(v)) throw new ToolError('A JSON Schema is an object, like {"type": "object", "properties": {…}}.');
  return v;
}

export function toPrompt(schema: S) {
  const w = new Walker(schema);
  const fields = w.lines(schema, '', [], 0);
  const title = typeof schema.title === 'string' && schema.title.trim() ? schema.title.trim() : 'the object';
  const prompt = `Extract the information from the input below and return ONLY valid JSON for "${title}".\nNo prose, no code fences.\n\n`
    + `Fields:\n${fields.length ? fields.join('\n') : '- (the schema lists no properties)'}\n\n`
    + 'Rules:\n- Use null for anything not present. Never invent values.\n- Keep types exact (numbers are numbers).\n\n'
    + `Shape:\n${JSON.stringify(w.example(schema, [], 0), null, 2)}\n\nInput:\n{{input}}`;
  return { prompt, fields: fields.length, title };
}

export const Options = z.object({ text: z.string().max(MAX_CHARS) }).strict();
export type Options = z.infer<typeof Options>;

export const schema: ToolDef<Options> = {
  id: 'schema',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, _files, opts) {
    const p = Options.safeParse(opts);
    if (!p.success) throw new ToolError(`That schema is longer than ${MAX_CHARS.toLocaleString('en')} characters.`);
    const r = toPrompt(parseSchema(p.data.text));
    return {
      files: [{ name: 'schema-prompt.txt', type: 'text/plain', bytes: new TextEncoder().encode(r.prompt) }],
      message: `Prompt ready for ${r.title === 'the object' ? 'the schema' : `"${r.title}"`}, with ${r.fields} field${r.fields === 1 ? '' : 's'}.`,
      stats: { fields: r.fields },
    };
  },
};
