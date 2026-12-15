import { getEncoding } from 'js-tiktoken';
import { describe, expect, it } from 'vitest';
import { tokRange } from '@/lib/tokens';
import { count } from '@/tools/tokens/tool';
import { TEXTS } from './fixtures/texts';
import { MORE } from './fixtures/more-texts';
import { recorder } from './record';

const rec = recorder('tokens');
const ALL = [...TEXTS.filter(t => t.text.length < 100_000), ...MORE];
const o200k = getEncoding('o200k_base'), cl100k = getEncoding('cl100k_base');

describe('token counter', () => {
  it('has no exact counts to compare: it gives a generic estimate, so the estimate is checked against the official tokenizers', () => {
    expect(ALL.length).toBe(50);
    const rows = ALL.filter(t => t.text.trim()).map(t => {
      const r = tokRange(t.text), o = o200k.encode(t.text).length, c = cl100k.encode(t.text).length;
      return { name: t.name, base: r.lo, gen: r.gen, hi: r.hi, o200k: o, cl100k: c, err: Math.round((r.lo - o) / o * 100) };
    });
    console.table(rows);
    // The "base" is meant to be an o200k-style count; the shown range is base … 1.59× (prose) or 1.7× (code).
    const inRange = rows.filter(x => x.o200k >= x.base * 0.75 && x.o200k <= x.hi);
    rec({ tool: 'Token counter', check: 'o200k_base count (js-tiktoken) within the shown range (−25% of the low end to the high end)', inputs: rows.length, pass: inRange.length, fail: rows.length - inRange.length,
      example: rows.filter(x => !inRange.includes(x)).map(x => `${x.name}: o200k ${x.o200k}, shown ${x.base}–${x.hi}`).join('; ') || undefined });
    expect(count('hello world').words).toBe(2);
    // Known limit: a long run of one repeated letter ("aaaa…") is one or two tokens in o200k but costs like a long word here.
    expect(rows.filter(x => !inRange.includes(x)).map(x => x.name)).toEqual(['Repeated characters']);
    const abs = rows.map(x => Math.abs(x.err)).sort((a, b) => a - b);
    expect(abs[abs.length >> 1]).toBeLessThanOrEqual(10);
  });
});
