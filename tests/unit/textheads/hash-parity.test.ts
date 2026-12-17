// JS and Python must hash and featurise text identically (Sebin, interim upgrade Part 1): the heads are trained in
// Python (scripts/sitegen/heads_train.py) and run in the browser. Fixture written by
// `python3 scripts/sitegen/features.py --parity`; any mismatch fails.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { flags, hashed, murmur3, tokens } from '@/engines/textheads/features';

type Row = { text: string; hash: number; tokens: string[]; flags: number[]; keys: number; n: number; sumsq: number; features?: [number, number][] };
const rows = (JSON.parse(fs.readFileSync('tests/fixtures/sitemaker/hash-parity.json', 'utf8')) as { items: Row[] }).items;

describe('MurmurHash3 x86_32 and text features match the Python training script', () => {
  it('has 200 fixed strings', () => expect(rows.length).toBe(200));
  it('known MurmurHash3 values', () => {
    expect(murmur3('')).toBe(0);
    expect(murmur3('hello')).toBe(0x248bfa47);
    expect(murmur3('The quick brown fox jumps over the lazy dog')).toBe(0x2e4ff723);
  });
  it('every string: same hash, tokens, flags and feature buckets', () => {
    const bad: string[] = [];
    for (const r of rows) {
      const f = hashed(r.text), keys = [...f.keys()].sort((a, b) => a - b);
      const sumsq = [...f.values()].reduce((a, v) => a + v * v, 0);
      if (murmur3(r.text) !== r.hash) bad.push(`hash: ${JSON.stringify(r.text)}`);
      if (JSON.stringify(tokens(r.text)) !== JSON.stringify(r.tokens)) bad.push(`tokens: ${JSON.stringify(r.text)}`);
      if (JSON.stringify(flags(r.text)) !== JSON.stringify(r.flags)) bad.push(`flags: ${JSON.stringify(r.text)} ${flags(r.text)} vs ${r.flags}`);
      if (keys.length !== r.n || murmur3(keys.join(',')) !== r.keys) bad.push(`buckets: ${JSON.stringify(r.text)}`);
      if (Math.abs(sumsq - r.sumsq) > 1e-5) bad.push(`values: ${JSON.stringify(r.text)}`);
      for (const [k, v] of r.features ?? []) if (Math.abs((f.get(k) ?? NaN) - v) > 1e-6) { bad.push(`value ${k}: ${JSON.stringify(r.text)}`); break; }
    }
    expect(bad).toEqual([]);
  });
});
