// Generic token estimate. base ≈ an o200k-style count. Closed models measured 1.0×–1.59× (English) / 1.70× (code) of
// o200k. Generic = the geometric midpoint (√1.59 ≈ 1.26 prose, √1.70 ≈ 1.30 code), so most closed models land within
// about −21%…+26% of it.
//
// Until group 11 the base was characters ÷ 4, which is right for English prose but 30–70% low for Chinese, Japanese,
// Arabic, Hindi, emoji, numbers and code (checked against the o200k_base tokenizer on 50 texts,
// tests/correctness/tokens.test.ts). The base now follows the shape of o200k's own pre-tokenizer: it splits the text
// into words, numbers of up to three digits, spaces and symbols, and gives each piece a cost by its script. Median
// error against o200k on those texts: 7% (was 23%). It is still an estimate: no tokenizer file is loaded.
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const LATIN = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}]+$/u;
const PIECE = /['’](?:s|t|re|ve|m|ll|d)(?!\p{L})|[^\s\p{L}\p{N}]?\p{L}[\p{L}\p{M}]*|\p{N}{1,3}|\s+|[^\s\p{L}\p{N}]+/giu;
const enc = new TextEncoder();

function pieceCost(p: string): number {
  if (/^\s+$/u.test(p)) return p === ' ' ? 0 : 1;
  if (/^\p{N}/u.test(p) || /^['’]\p{L}/u.test(p)) return 1;
  const w = /\p{L}/u.test(p) ? p.replace(/^[^\p{L}]/u, '') : '';
  if (w) {
    const len = [...w.replace(/\p{M}/gu, '')].length, marks = (w.match(/\p{M}/gu) ?? []).length;
    if (SPACELESS.test(w)) return len * 0.95;
    if (LATIN.test(w)) return /^\p{Script=Latin}/u.test(w) ? (len <= 8 ? 1 : 1 + (len - 8) / 4) + marks * 0.5 : 1 + len / 6;
    return /\p{Script=Arabic}/u.test(w) ? Math.max(1, len / 2.4) + marks * 0.6 : Math.max(1, (len + marks) / 2.4);
  }
  // Symbols and punctuation: ASCII by length, other symbols (emoji, flags) by their UTF-8 bytes.
  const ascii = p.replace(/[^\x21-\x7e]/g, '').length;
  return Math.ceil(ascii / 2) + enc.encode(p.replace(/[\x21-\x7e]/g, '')).length / 2.2;
}
export function tokBase(s: string): number {
  if (!s.trim()) return 0;
  // Words repeat, so each piece's cost is worked out once per call (at most 50,000 kept).
  const seen = new Map<string, number>();
  let n = 0;
  for (const m of s.matchAll(PIECE)) {
    const p = m[0];
    let c = seen.get(p);
    if (c === undefined) { c = pieceCost(p); if (seen.size < 50_000) seen.set(p, c); }
    n += c;
  }
  return Math.max(1, Math.round(n));
}
export const looksCode = (s: string) => (s.match(/[{}();=<>[\]]/g) ?? []).length / Math.max(1, s.length) > 0.04;
export function tokRange(s: string) {
  const b = tokBase(s), code = looksCode(s), hi = code ? 1.7 : 1.59;
  return { gen: Math.round(b * Math.sqrt(hi)), lo: b, hi: Math.round(b * hi), code };
}
export const tok = (s: string) => tokRange(s).gen;
