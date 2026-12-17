// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text. These features describe one piece of the user's own text and nothing else.
//
// Text features for the Website maker's heads (Sebin, interim upgrade Part 1, 2026-12-16):
//   blink mean vector (256) ++ hashed word 1–2-grams ++ hashed char_wb 2–4-grams ++ small flags.
// Hashing: MurmurHash3 x86_32, seed 0, over the UTF-8 bytes; bucket = low 14 bits, sign = top bit (set means minus).
// Each hashed block is L2-normalised on its own. scripts/sitegen/features.py is the same code in Python; the test
// tests/unit/textheads/hash-parity.test.ts checks both give identical hashes and features on 200 fixed strings.

export const BUCKETS = 1 << 14;
export const BLINK_DIM = 256;
export const FLAG_NAMES = ['has_price', 'has_time', 'has_contact', 'ends_q', 'has_q', 'digit_ratio', 'len_0_5', 'len_6_12', 'len_13_25', 'len_26_up'] as const;
export const WORD0 = BLINK_DIM, CHAR0 = WORD0 + BUCKETS, FLAG0 = CHAR0 + BUCKETS, DIM = FLAG0 + FLAG_NAMES.length;

const enc = new TextEncoder();
/** MurmurHash3 x86_32 of the UTF-8 bytes of `s`, as an unsigned 32-bit integer. */
export function murmur3(s: string, seed = 0): number {
  const k = enc.encode(s), n = k.length, nb = n >>> 2;
  let h = seed >>> 0;
  const c1 = 0xcc9e2d51, c2 = 0x1b873593;
  for (let i = 0; i < nb; i++) {
    const o = i * 4;
    let x = (k[o]! | (k[o + 1]! << 8) | (k[o + 2]! << 16) | (k[o + 3]! << 24)) >>> 0;
    x = Math.imul(x, c1); x = (x << 15) | (x >>> 17); x = Math.imul(x, c2);
    h ^= x; h = (h << 13) | (h >>> 19); h = (Math.imul(h, 5) + 0xe6546b64) >>> 0;
  }
  let x = 0; const t = nb * 4;
  switch (n & 3) {
    case 3: x ^= k[t + 2]! << 16; // falls through
    case 2: x ^= k[t + 1]! << 8; // falls through
    case 1: x ^= k[t]!; x = Math.imul(x, c1); x = (x << 15) | (x >>> 17); x = Math.imul(x, c2); h ^= x;
  }
  h ^= n; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

/** NFKC, lower case, then runs of letters, marks and digits. */
export const norm = (t: string) => t.normalize('NFKC').toLowerCase();
export const tokens = (t: string) => norm(t).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

function add(m: Map<number, number>, key: string, base: number) {
  const h = murmur3(key);
  const i = base + (h & (BUCKETS - 1));
  m.set(i, (m.get(i) ?? 0) + (h & 0x80000000 ? -1 : 1));
}
function l2(m: Map<number, number>) {
  let s = 0; for (const v of m.values()) s += v * v;
  const r = s > 0 ? 1 / Math.sqrt(s) : 0;
  for (const [k, v] of m) m.set(k, v * r);
}

// ASCII-only patterns, so JavaScript and Python (re.ASCII) read them the same way.
const PRICE = /(\$|€|£|₹|\b(aed|dhs?|dirhams?|usd|eur|inr|rs)\b|\bper (month|year|hour|session|person|user|night)\b|\b\d+([.,]\d+)? ?(dollars?|euros?|pounds?)\b)/;
const TIME = /(\b\d{1,2}([:.]\d\d)? ?(am|pm)\b|\b\d{1,2}:\d\d\b|\b(mon|tue|wed|thu|fri|sat|sun)(day)?s?\b|\b(weekdays?|weekends?|noon|midnight)\b)/;
const CONTACT = /([^ \t\n\r@]+@[^ \t\n\r@]+\.[a-z]{2,}|\+?[0-9][0-9 \-]{6,}[0-9]|\bwhatsapp\b)/;

/** The flags, in FLAG_NAMES order. */
export function flags(text: string): number[] {
  const t = norm(text), cps = Array.from(text), n = tokens(text).length;
  const digits = cps.filter(c => c >= '0' && c <= '9').length;
  return [+PRICE.test(t), +TIME.test(t), +CONTACT.test(t), +/\?[ \t\n\r]*$/.test(t), +t.includes('?'),
    cps.length ? Math.round((digits / cps.length) * 1e6) / 1e6 : 0, +(n <= 5), +(n >= 6 && n <= 12), +(n >= 13 && n <= 25), +(n >= 26)];
}

/** The hashed and flag part of the features, as a sparse map from index to value (no blink part). */
export function hashed(text: string): Map<number, number> {
  const ts = tokens(text), w = new Map<number, number>(), c = new Map<number, number>();
  ts.forEach((x, i) => { add(w, x, WORD0); if (i + 1 < ts.length) add(w, `${x} ${ts[i + 1]}`, WORD0); });
  for (const x of ts) {
    const s = Array.from(` ${x} `);
    for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= s.length; i++) add(c, s.slice(i, i + n).join(''), CHAR0);
  }
  l2(w); l2(c);
  const out = new Map<number, number>([...w, ...c]);
  flags(text).forEach((v, i) => { if (v) out.set(FLAG0 + i, v); });
  return out;
}

/** All features: the blink vector first, then hashed(text). */
export function features(text: string, vec: ArrayLike<number>): Map<number, number> {
  if (vec.length !== BLINK_DIM) throw new Error(`blink vector length ${vec.length}, expected ${BLINK_DIM}`);
  const m = new Map<number, number>();
  for (let i = 0; i < BLINK_DIM; i++) if (vec[i]) m.set(i, vec[i]!);
  for (const [k, v] of hashed(text)) m.set(k, v);
  return m;
}
