// ID number check for OCR output (Sebin 12-16): a 12-digit Aadhaar-style number (4-4-4 groups) read with look-alike
// letters or a misread digit is never replaced. When it fails the Verhoeff check, a note is added after it, and when
// exactly one likely correction passes, that correction is suggested. Pure, so it is tested directly.
import { verhoeff } from '../pii/tool';

const LOOK: Record<string, string> = { A: '4', O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', b: '6', T: '7', g: '9', q: '9' };
const SWAP: [string, string][] = [['3', '8'], ['5', '6'], ['0', '8'], ['1', '7'], ['2', '7'], ['6', '8'], ['3', '9'], ['0', '6'], ['4', '9'], ['5', '9'], ['0', '9']];
const CH = '[0-9AOoDQIli|SsBZzGbTgq]';
// Exactly three groups: a fourth group before or after (a 16-digit card number) is not an ID number.
const GROUPS = new RegExp(
  `(?<![\\w]|(?<![\\w])${CH}{4}[ -])(${CH}{4})[ -](${CH}{4})[ -](${CH}{4})(?![\\w]|[ -]${CH}{4}(?![\\w]))`, 'gu');

/** Possible readings of 12 digits: one swap of a commonly confused digit pair. */
function oneSwaps(d: string): string[] {
  const out = new Set<string>();
  for (let i = 0; i < d.length; i++) for (const [a, b] of SWAP) {
    if (d[i] === a) out.add(d.slice(0, i) + b + d.slice(i + 1));
    if (d[i] === b) out.add(d.slice(0, i) + a + d.slice(i + 1));
  }
  return [...out];
}
const fmt = (d: string) => `${d.slice(0, 4)} ${d.slice(4, 8)} ${d.slice(8)}`;

/** Adds a check note after each 12-digit number that fails Verhoeff; the text as read is kept. */
export function idHints(text: string): string {
  return text.replace(GROUPS, (m, a: string, b: string, c: string) => {
    const raw = a + b + c;
    if (!/\d{6}/.test(raw.replace(/\D/g, '') )) return m;            // mostly letters: not a number
    const d = [...raw].map(x => LOOK[x] ?? x).join('');
    if (!/^\d{12}$/.test(d)) return m;
    if (verhoeff(d)) return d === raw ? m : `${m} (may be ${fmt(d)})`;
    const ok = oneSwaps(d).filter(x => /^[2-9]/.test(x) && verhoeff(x));
    return ok.length === 1 ? `${m} (check digit doesn't match; may be ${fmt(ok[0]!)})` : `${m} (check digit doesn't match; may be misread)`;
  });
}
