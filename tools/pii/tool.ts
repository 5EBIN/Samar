// PII and secret redactor: the demo's pii tool. Pattern rules replace personal data and secrets with numbered placeholders.
import { z } from 'zod';
import { HIDDEN_CHARS } from '@/lib/content/schema';
import { ToolError, type ToolDef } from '../types';

export const KINDS = ['key', 'jwt', 'email', 'card', 'phone', 'ip'] as const;
export type Kind = (typeof KINDS)[number];
/** Order matters: keys and tokens first, so an email or number inside a token is not split off. */
export const RULES: readonly (readonly [Kind, string, RegExp])[] = [
  ['key', 'API keys', /\b(?:sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b/g],
  ['jwt', 'Tokens (JWT)', /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g],
  ['email', 'Emails', /[\w.+-]+@[\w-]+\.[\w.-]+\w/g],
  ['card', 'Card numbers', /\b(?:\d[ -]?){13,19}\b/g],
  ['phone', 'Phone numbers', /\+?\d[\d\s().-]{7,}\d/g],
  ['ip', 'IP addresses', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
];
export const MAX_CHARS = 5_000_000;

/** Luhn check, so long order numbers are not taken for card numbers. */
export function luhn(s: string) {
  const d = s.replace(/\D/g, '');
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]!; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return d.length >= 13 && sum % 10 === 0;
}
/** A phone match is kept only with 9 or more digits and when it is not a date or a date and time. */
const isPhone = (m: string) => m.replace(/\D/g, '').length >= 9 && !/^\d{4}-\d{2}-\d{2}\b/.test(m) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(m);
const isIp = (m: string) => m.split('.').every(x => +x <= 255);

export type Redacted = { text: string; counts: Record<Kind, number>; hidden: number };
/** Replaces every match of the chosen kinds. The same value gets the same placeholder each time it appears. */
export function redact(input: string, kinds: readonly Kind[]): Redacted {
  if (input.length > MAX_CHARS) throw new ToolError('That text is too long for this tab.');
  const hiddenRe = new RegExp(HIDDEN_CHARS.source, 'g');
  const hidden = (input.match(hiddenRe) ?? []).length;
  let s = input.replace(hiddenRe, '');
  const counts = Object.fromEntries(KINDS.map(k => [k, 0])) as Record<Kind, number>;
  for (const [k, , re] of RULES) {
    if (!kinds.includes(k)) continue;
    const seen = new Map<string, string>();
    s = s.replace(re, m => {
      if (k === 'card' && !luhn(m)) return m;
      if (k === 'phone' && !isPhone(m)) return m;
      if (k === 'ip' && !isIp(m)) return m;
      const lead = k === 'card' ? m.match(/^\s*/)![0] : '', trail = k === 'card' ? m.match(/[ -]*$/)![0] : '';
      const v = m.slice(lead.length, m.length - trail.length), key = k === 'card' || k === 'phone' ? v.replace(/\D/g, '') : v;
      let ph = seen.get(key);
      if (!ph) { ph = `[${k.toUpperCase()}_${seen.size + 1}]`; seen.set(key, ph); }
      return lead + ph + trail;
    });
    counts[k] = seen.size;
  }
  return { text: s, counts, hidden };
}

export const SAMPLE = 'Hi team, customer Priya Nair (priya.nair@example.com, +971 50 123 4567) says checkout fails.\nServer 10.24.3.18 logs show key sk-test_51HxQ2abcDEFghiJKLmnop used with card 4111 1111 1111 1111.\nSession: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abc123def456​';

export const Options = z.object({ text: z.string().max(MAX_CHARS), kinds: z.array(z.enum(KINDS)).max(KINDS.length) }).strict();
export type Options = z.infer<typeof Options>;

export const pii: ToolDef<Options> = {
  id: 'pii',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, _files, opts) {
    const o = Options.parse(opts), r = redact(o.text, o.kinds);
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
    return {
      files: [{ name: 'redacted.txt', type: 'text/plain', bytes: new TextEncoder().encode(r.text) }],
      message: `Replaced ${total} value${total === 1 ? '' : 's'}${r.hidden ? ` and removed ${r.hidden} hidden character${r.hidden === 1 ? '' : 's'}` : ''}. Names and street addresses are not found by these rules, so check the text.`,
      kind: 'warn',
      stats: { ...r.counts, hidden: r.hidden },
    };
  },
};
