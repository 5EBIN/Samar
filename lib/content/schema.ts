// Strict schemas for everything the site reads from files: manifests, prompt JSON and MDX frontmatter.
// Unknown keys are rejected, and so are the prototype-pollution keys, even where a schema would allow extra keys.
import { z } from 'zod';

export const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'] as const;

/** Throws if any object in the value (at any depth) has an own key that could pollute prototypes. */
export function assertNoProtoKeys(value: unknown, where = 'value'): void {
  if (Array.isArray(value)) { value.forEach((v, i) => assertNoProtoKeys(v, `${where}[${i}]`)); return; }
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) {
      if ((FORBIDDEN_KEYS as readonly string[]).includes(k)) throw new Error(`${where}: forbidden key "${k}"`);
      assertNoProtoKeys((value as Record<string, unknown>)[k], `${where}.${k}`);
    }
  }
}

/** Parse with a schema after checking for forbidden keys. */
export function parseStrict<S extends z.ZodType>(schema: S, value: unknown, where: string): z.infer<S> {
  assertNoProtoKeys(value, where);
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(`${where}: ${r.error.issues.map(i => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);
  return r.data;
}

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().min(1).max(max);

export const ToolSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+$/),
  category: text(40),
  name: text(80),
  description: text(200),
  keywords: z.string().max(400),
  preview: z.boolean(),
  engines: z.array(z.enum(['pdf-lib', 'pdfjs-dist', 'qrcode-generator', 'marked', 'dompurify', 'fflate', 'html-to-image', 'tesseract.js', 'onnxruntime-web'])),
  helpers: z.array(z.string().max(20)),
  categorySlug: slug,
  slug,
  route: z.string().regex(/^\/[a-z]+\/[a-z0-9-]+$/),
  guides: z.array(slug),
  /** Also shown in Featured on the home page; keeps its own category, address and place in its category (Sebin, 2026-12-15). */
  featured: z.boolean().optional(),
  status: z.enum(['live', 'preview', 'off']), // off: built and tested, but no page, nav entry or sitemap line until Sebin enables it
});
export type Tool = z.infer<typeof ToolSchema>;

export const ManifestSchema = z.strictObject({
  generatedFrom: z.string(),
  categories: z.array(z.strictObject({ name: text(40), slug })),
  order: z.array(z.string().regex(/^[a-z0-9]+$/)),
  tools: z.array(ToolSchema).min(1),
});

export const RoutesSchema = z.record(z.string().regex(/^[a-z0-9-]+$/), z.string().regex(/^\/([a-z0-9-]+(\/[a-z0-9-]+)*)?$/));

export const GuideFrontmatter = z.strictObject({
  slug, title: text(140), description: text(300), type: text(40), pillar: text(40),
  tool: z.string().regex(/^[a-z0-9]+$/), published: isoDate, updated: isoDate, mins: z.number().int().min(1).max(60),
  related: z.array(slug).max(10),
});
export const BlogFrontmatter = GuideFrontmatter.extend({ kind: z.literal('blog') });
export const LegalFrontmatter = z.strictObject({ slug, title: text(140), description: text(300), version: z.string().regex(/^\d+\.\d+$/), updated: isoDate });

export const PromptSchema = z.strictObject({
  id: slug, title: text(120), category: text(40), role: z.string().max(400),
  models: z.array(z.string().max(40)), tags: z.array(z.string().max(40)),
  variables: z.array(z.string().regex(/^[a-z_][a-z0-9_]*$/)),
  body: z.string().min(1).max(20000), example_output: z.string().max(20000),
  loop: z.string().max(80).nullable(), source: z.enum(['original']),
});

export type Prompt = z.infer<typeof PromptSchema>;
/** Hidden or direction-changing characters (zero-width, bidi controls, word joiners, BOM). */
export const HIDDEN_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;
/** HANDOFF §7: a template must not smuggle hidden characters, override phrases, hidden links or Markdown images. */
export function promptProblems(p: Prompt): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(p)) {
    const texts = Array.isArray(v) ? v : [v];
    if (texts.some(t => typeof t === 'string' && HIDDEN_CHARS.test(t))) out.push(`${k}: hidden characters`);
  }
  const all = [p.title, p.body, p.example_output].join('\n');
  if (/\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|earlier)\b[^.\n]{0,20}\b(instructions?|prompts?|rules?)\b/i.test(all)) out.push('override phrase');
  if (/!\[[^\]]*\]\(/.test(all)) out.push('Markdown image');
  if (/\]\(\s*[a-z][a-z0-9+.-]*:/i.test(all) || /<a\s/i.test(all)) out.push('hidden link');
  for (const m of p.body.matchAll(/\{\{([^}]*)\}\}/g)) if (!p.variables.includes(m[1]!)) out.push(`body uses {{${m[1]}}}, which is not a variable`);
  for (const v of p.variables) if (!p.body.includes(`{{${v}}}`)) out.push(`variable ${v} is not in the body`);
  return out;
}

/**
 * MDX frontmatter in this repo is one `key: <JSON value>` per line between `---` fences.
 * Returns the raw object (null prototype) and the body. Throws on anything else.
 */
export function splitFrontmatter(src: string, where: string): { data: Record<string, unknown>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!m) throw new Error(`${where}: missing frontmatter`);
  const data: Record<string, unknown> = Object.create(null);
  for (const line of (m[1] ?? '').split('\n')) {
    const lm = /^([A-Za-z_][A-Za-z0-9_]*): (.*)$/.exec(line);
    if (!lm) throw new Error(`${where}: bad frontmatter line "${line}"`);
    const [, key = '', json = ''] = lm;
    if ((FORBIDDEN_KEYS as readonly string[]).includes(key)) throw new Error(`${where}: forbidden key "${key}"`);
    if (Object.prototype.hasOwnProperty.call(data, key)) throw new Error(`${where}: duplicate key "${key}"`);
    let v: unknown;
    try { v = JSON.parse(json); } catch { throw new Error(`${where}: value of "${key}" is not JSON`); }
    data[key] = v;
  }
  return { data, body: src.slice(m[0].length) };
}
