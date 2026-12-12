import { afterEach, describe, expect, it, vi } from 'vitest';
import { findMatches, MAX_MATCHES } from '@/tools/regex/match';
import { regex, runRegex, SAMPLE_P, SAMPLE_T, TIMEOUT } from '@/tools/regex/tool';
import { fakeCtx } from '../../helpers-tools';

const ok = (r: ReturnType<typeof findMatches>) => { if ('err' in r) throw new Error(r.err); return r; };

describe('Regex tester', () => {
  it('finds the sample emails with their groups', () => {
    const r = ok(findMatches(SAMPLE_P, 'gi', SAMPLE_T));
    expect(r.o.map(m => [m.i, m.v, m.g])).toEqual([[9, 'aisha@example.com', ['aisha', 'example.com']], [28, 'omar@mail.example.ae', ['omar', 'mail.example.ae']]]);
    expect(r.more).toBe(false);
  });
  it('without g, only the first match', () => {
    expect(ok(findMatches(SAMPLE_P, 'i', SAMPLE_T)).o).toHaveLength(1);
  });
  it('steps past empty matches, by code point with u', () => {
    expect(ok(findMatches('x*', 'g', 'ab')).o.map(m => m.i)).toEqual([0, 1, 2]);
    expect(ok(findMatches('', 'gu', '😀a')).o.map(m => m.i)).toEqual([0, 2, 3]);
  });
  it('named and unmatched groups', () => {
    const r = ok(findMatches('(?<user>\\w+)@(x)?', 'g', 'a@ b@x'));
    expect(r.o[0]).toEqual({ i: 0, v: 'a@', g: ['a', null], n: { user: 'a' } });
    expect(r.o[1]!.g).toEqual(['b', 'x']);
  });
  it('stops at 500 matches and says there are more', () => {
    const r = ok(findMatches('a', 'g', 'a'.repeat(600)));
    expect(r.o).toHaveLength(MAX_MATCHES);
    expect(r.more).toBe(true);
    expect(ok(findMatches('a', 'g', 'a'.repeat(500))).more).toBe(false);
  });
  it('reports a bad pattern, ignores repeated or unknown flags', () => {
    const r = findMatches('(', 'g', 'x');
    expect('err' in r && r.err).toMatch(/Invalid regular expression/);
    expect(ok(findMatches('A', 'giix', 'a')).o).toHaveLength(1);
  });
  it('pipeline: matches.json; a bad pattern or flag is an error', async () => {
    const r = await regex.pipeline(fakeCtx({}), [], { pattern: '\\d+', text: 'a1 b22' });
    expect(JSON.parse(new TextDecoder().decode(r.files[0]!.bytes)).map((m: { v: string }) => m.v)).toEqual(['1', '22']);
    await expect(regex.pipeline(fakeCtx({}), [], { pattern: '[' })).rejects.toThrow(/Invalid regular expression/);
    await expect(regex.pipeline(fakeCtx({}), [], { pattern: 'a', flags: 'x' })).rejects.toThrow();
  });
  describe('time limit', () => {
    afterEach(() => vi.unstubAllGlobals());
    class Silent { static made: Silent[] = []; terminated = false; onmessage: unknown; onerror: unknown; constructor() { Silent.made.push(this); } postMessage() {} terminate() { this.terminated = true; } }
    it('stops a worker that does not answer in time', async () => {
      vi.stubGlobal('Worker', Silent);
      const r = await runRegex('(a+)+$', 'g', 'a'.repeat(40) + '!', 20).done;
      expect(r).toEqual({ err: TIMEOUT });
      expect(Silent.made.at(-1)!.terminated).toBe(true);
    });
    it('a cancelled run terminates its worker', () => {
      vi.stubGlobal('Worker', Silent);
      runRegex('a', 'g', 'a').cancel();
      expect(Silent.made.at(-1)!.terminated).toBe(true);
    });
  });
});
