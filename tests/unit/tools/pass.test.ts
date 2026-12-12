import { describe, expect, it } from 'vitest';
import { charsEntropy, makeChars, makeWords, pass, rnd, SETS, strengthWord, WORDS, wordsEntropy } from '@/tools/pass/tool';
import { fakeCtx } from '../../helpers-tools';

describe('Password generator', () => {
  it('rnd rejects the top of the range (no modulo bias) and stays in range', () => {
    // n = 3: 2^32 is not a multiple of 3, so the highest value 4294967295 must be redrawn.
    const seq = [4294967295, 7];
    let i = 0;
    expect(rnd(3, a => { a[0] = seq[i++]!; return a; })).toBe(1);
    expect(i).toBe(2);
    const seen = new Set(Array.from({ length: 2000 }, () => rnd(6)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('characters: length, only chosen sets, every chosen set present, no look-alikes', () => {
    for (let k = 0; k < 200; k++) {
      const p = makeChars(8, ['up', 'nu', 'sy']).password;
      expect(p).toHaveLength(8);
      expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[2-9]/); expect(p).toMatch(/[!@#$%^&*\-_=+]/);
      expect(p).not.toMatch(/[a-z01OIl]/);
    }
    expect(makeChars(12, []).password).toMatch(/^[a-z]{12}$/);
    expect(() => makeChars(7, ['lo'])).toThrow('8 to 64');
    expect(Object.values(SETS).join('')).not.toMatch(/[0O1lI]/);
  });
  it('entropy: plain n·log2(pool) for one set, a little less when every set must appear', () => {
    expect(charsEntropy(20, ['lo'])).toBeCloseTo(20 * Math.log2(25), 9);
    const all = charsEntropy(20, ['up', 'lo', 'nu', 'sy']);
    expect(all).toBeLessThan(20 * Math.log2(69));
    expect(all).toBeGreaterThan(20 * Math.log2(69) - 0.5);
    expect(strengthWord(all)).toBe('Excellent');
    expect([strengthWord(49), strengthWord(50), strengthWord(72), strengthWord(100)]).toEqual(['Weak', 'Fair', 'Strong', 'Excellent']);
  });
  it('passphrase: words from the list, hyphens, a number to 99; the list is unique and starts with the demo words', () => {
    const m = makeWords(5);
    const parts = m.password.split('-');
    expect(parts).toHaveLength(6);
    for (const w of parts.slice(0, 5)) expect(WORDS).toContain(w);
    expect(+parts[5]!).toBeLessThan(100);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    expect(WORDS.length).toBeGreaterThanOrEqual(256);
    expect(WORDS.slice(0, 3)).toEqual(['orbit', 'maple', 'tiger']);
    expect(WORDS.every(w => /^[a-z]{3,8}$/.test(w))).toBe(true);
    expect(m.bits).toBeCloseTo(wordsEntropy(5), 9);
    expect(() => makeWords(2)).toThrow('3 to 12');
  });
  it('pipeline: password.txt with the bits in the message', async () => {
    const r = await pass.pipeline(fakeCtx({}), [], { mode: 'words', words: 9 });
    expect(r.files[0]!.name).toBe('password.txt');
    expect(r.message).toMatch(/^\d+ bits: (Strong|Excellent)\.$/);
    const c = await pass.pipeline(fakeCtx({}), [], {});
    expect(new TextDecoder().decode(c.files[0]!.bytes)).toHaveLength(20);
  });
});
