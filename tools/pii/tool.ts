// PII and secret redactor: the demo's pii tool. Pattern rules replace personal data and secrets with numbered placeholders.
import { z } from 'zod';
import { HIDDEN_CHARS } from '@/lib/content/schema';
import { ToolError, type ToolDef } from '../types';

export const KINDS = ['iban', 'key', 'jwt', 'email', 'aadhaar', 'card', 'phone', 'ip'] as const;
export type Kind = (typeof KINDS)[number];
/** Order matters: IBANs first, so the line and character in their notes are those of your text (an IBAN cannot start
 * inside a key, token or email: it needs a non-letter before it); then keys and tokens, so an email or number inside a
 * token is not split off; Aadhaar numbers before cards and phones, so a 12-digit Aadhaar or 16-digit VID is not taken for
 * one of them; cards and phones last among numbers. */
export const RULES: readonly (readonly [Kind, string, RegExp])[] = [
  ['iban', 'IBANs', /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}(?![a-z0-9])/g],
  ['key', 'API keys', /\b(?:sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b/g],
  ['jwt', 'Tokens (JWT)', /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g],
  ['email', 'Emails', /[\w.+-]+@[\w-]+\.[\w.-]+\w/g],
  // Aadhaar (12 digits), its 16-digit Virtual ID, and the masked form printed on e-Aadhaar (XXXX XXXX 1234); single spaces allowed between groups of four.
  ['aadhaar', 'Aadhaar numbers', /(?<![\dA-Za-z])(?:[Xx*]{4} ?[Xx*]{4} ?\d{4}|\d{4} ?\d{4} ?\d{4}(?: ?\d{4})?)(?![\dA-Za-z])/g],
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
// Verhoeff check digit (Verhoeff 1969), as UIDAI uses for Aadhaar and VID numbers. Our own code from the published
// tables (dihedral group D5 multiplication, the position permutation and the inverse); no library.
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
  [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],
  [4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
const VINV = [0,4,3,2,1,5,6,7,8,9];
/** True when the digits (check digit last) pass the Verhoeff check. */
export function verhoeff(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  for (let i = 0; i < digits.length; i++) c = VD[c]![VP[i % 8]![+digits[digits.length - 1 - i]!]!]!;
  return c === 0;
}
/** The Verhoeff check digit for a run of digits (for building test numbers). */
export function verhoeffDigit(digits: string): number {
  let c = 0;
  for (let i = 0; i < digits.length; i++) c = VD[c]![VP[(i + 1) % 8]![+digits[digits.length - 1 - i]!]!]!;
  return VINV[c]!;
}
/** An Aadhaar match is kept when it is masked (XXXX XXXX 1234), a 12-digit number that starts 2 to 9, passes Verhoeff and
 *  is not a palindrome, or a 16-digit Virtual ID that passes Verhoeff. */
export function isAadhaar(m: string): boolean {
  if (/[Xx*]/.test(m)) return true;
  const d = m.replace(/ /g, '');
  if (d.length === 12) return /^[2-9]/.test(d) && verhoeff(d) && d !== [...d].reverse().join('');
  return d.length === 16 && verhoeff(d);
}
/** A phone match is kept only with 9 or more digits and when it is not a date or a date and time. */
const isPhone = (m: string) => m.replace(/\D/g, '').length >= 9 && !/^\d{4}-\d{2}-\d{2}\b/.test(m) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(m);
const isIp = (m: string) => m.split('.').every(x => +x <= 255);

/** IBAN length by country: the SWIFT IBAN registry (ISO 13616), release 99, 2024. */
export const IBAN_LEN: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24,
  DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27,
  GT: 28, HN: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20,
  LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18, NO: 15, OM: 23, PK: 24,
  PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25,
  SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20, YE: 30,
};
/** ISO 13616 mod-97: move the first four characters to the end, letters to 10..35, and the number mod 97 must be 1. */
export function iban97(compact: string): boolean {
  let r = 0;
  for (const ch of compact.slice(4) + compact.slice(0, 4)) {
    const v = ch >= 'A' && ch <= 'Z' ? ch.charCodeAt(0) - 55 : ch.charCodeAt(0) - 48;
    r = v > 9 ? (r * 100 + v) % 97 : (r * 10 + v) % 97;
  }
  return r === 1;
}
export type IbanCheck = { ok: true; len: number } | { ok: false; len: number; why: string };
/** Checks the start of an IBAN-shaped run (spaces removed). A run longer than its country's length is cut to it, so a
 * code that follows the IBAN is not taken in. Unknown country codes return null: not an IBAN. */
export function checkIban(compact: string): IbanCheck | null {
  const cc = compact.slice(0, 2), want = IBAN_LEN[cc];
  if (!want) return null;
  if (compact.length < want) return { ok: false, len: compact.length, why: `has ${compact.length} characters; ${cc} IBANs have ${want}` };
  const v = compact.slice(0, want);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(v)) return { ok: false, len: want, why: 'has a character that is not a letter or digit' };
  return iban97(v) ? { ok: true, len: want } : { ok: false, len: want, why: "its check digits don't match (mod-97), so a character may be mistyped" };
}
/** Line and column (from 1) of an offset in a text. */
const where = (t: string, i: number) => { const before = t.slice(0, i), line = before.split('\n').length; return `line ${line}, character ${i - before.lastIndexOf('\n')}`; };
const shortIban = (v: string) => v.length > 12 ? v.slice(0, 9) + '…' : v;

/** notes: what is wrong and where, for values that look like one kind but fail its check (redacted all the same). */
export type Redacted = { text: string; counts: Record<Kind, number>; hidden: number; notes: string[] };
/** Replaces every match of the chosen kinds. The same value gets the same placeholder each time it appears. */
export function redact(input: string, kinds: readonly Kind[]): Redacted {
  if (input.length > MAX_CHARS) throw new ToolError('That text is too long for this tab.');
  const hiddenRe = new RegExp(HIDDEN_CHARS.source, 'g');
  const hidden = (input.match(hiddenRe) ?? []).length;
  let s = input.replace(hiddenRe, '');
  const counts = Object.fromEntries(KINDS.map(k => [k, 0])) as Record<Kind, number>;
  const notes: string[] = [];
  for (const [k, , re] of RULES) {
    if (!kinds.includes(k)) continue;
    const seen = new Map<string, string>();
    const place = (key: string) => { let ph = seen.get(key); if (!ph) { ph = `[${k.toUpperCase()}_${seen.size + 1}]`; seen.set(key, ph); } return ph; };
    if (k === 'iban') {
      // IBAN-shaped values of a registry country are redacted even when a check fails (a mistyped account number is still
      // personal data); the note says what is wrong and where. Positions count the characters you can see.
      const src = s;
      s = s.replace(re, (m, off: number) => {
        const compact = m.replace(/ /g, ''), c = checkIban(compact);
        if (!c) return m;
        let n = 0, end = 0;
        while (end < m.length && n < c.len) { if (m[end] !== ' ') n++; end++; }
        const v = m.slice(0, end).trimEnd(), rest = m.slice(v.length);
        if (!c.ok) notes.push(`IBAN at ${where(src, off)} (${shortIban(v)}): ${c.why}. Redacted anyway.`);
        return place(v.replace(/ /g, '')) + rest;
      });
      counts[k] = seen.size;
      continue;
    }
    s = s.replace(re, m => {
      if (k === 'aadhaar' && !isAadhaar(m)) return m;
      if (k === 'card' && !luhn(m)) return m;
      if (k === 'phone' && !isPhone(m)) return m;
      if (k === 'ip' && !isIp(m)) return m;
      const lead = k === 'card' ? m.match(/^\s*/)![0] : '', trail = k === 'card' ? m.match(/[ -]*$/)![0] : '';
      const v = m.slice(lead.length, m.length - trail.length), key = k === 'card' || k === 'phone' ? v.replace(/\D/g, '') : k === 'aadhaar' ? v.replace(/ /g, '').toUpperCase() : v;
      return lead + place(key) + trail;
    });
    counts[k] = seen.size;
  }
  return { text: s, counts, hidden, notes };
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
      message: `Replaced ${total} value${total === 1 ? '' : 's'}${r.hidden ? ` and removed ${r.hidden} hidden character${r.hidden === 1 ? '' : 's'}` : ''}. Names and street addresses are not found by these rules, so check the text.${r.notes.length ? ' ' + r.notes.join(' ') : ''}`,
      kind: 'warn',
      stats: { ...r.counts, hidden: r.hidden },
    };
  },
};
