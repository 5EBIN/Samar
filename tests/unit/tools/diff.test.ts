import { describe, expect, it } from 'vitest';
import { count, diff, diffLines, diffText, MAX_EDITS, SAMPLE_A, SAMPLE_B, type DiffLine } from '@/tools/diff/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

/** Plain LCS length, the demo's algorithm, to check the diff is minimal. */
function lcsLen(a: string[], b: string[]) {
  const d = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) d[i]![j] = a[i] === b[j] ? d[i + 1]![j + 1]! + 1 : Math.max(d[i + 1]![j]!, d[i]![j + 1]!);
  return d[0]![0]!;
}
const rebuild = (d: DiffLine[], side: '-' | '+') => d.filter(l => l[0] !== (side === '-' ? '+' : '-')).map(l => l[1]);

describe('Diff checker', () => {
  it('the sample: two lines changed, one added', () => {
    const d = diffLines(SAMPLE_A, SAMPLE_B);
    expect(count(d)).toEqual({ added: 3, removed: 2 });
    expect(diffText(d)).toBe([
      '- You are a helpful assistant.', '- Summarise the text in 5 bullets.', '+ You are a senior editor.', '+ Summarise the text in 3 bullets.',
      '  Use simple words.', '+ Keep it under 80 words.', '  End with a question.', ''].join('\n'));
    expect(diffText(d, true)).not.toContain('Use simple words');
  });
  it('is minimal and rebuilds both texts, on random inputs', () => {
    let s = 7;
    const r = () => (s = (s * 16807) % 2147483647);
    for (let t = 0; t < 200; t++) {
      const a = Array.from({ length: r() % 30 }, () => 'abcde'[r() % 5]!), b = Array.from({ length: r() % 30 }, () => 'abcde'[r() % 5]!);
      const d = diffLines(a.join('\n'), b.join('\n'));
      const A = a.length ? a : [''], B = b.length ? b : [''];
      expect(rebuild(d, '-')).toEqual(A);
      expect(rebuild(d, '+')).toEqual(B);
      expect(d.filter(l => l[0] === ' ').length).toBe(lcsLen(A, B));
    }
  });
  it('ignores spacing when asked, showing the changed text', () => {
    expect(count(diffLines('a  b\n c', 'a b\nc', true))).toEqual({ added: 0, removed: 0 });
    expect(diffLines('a  b', 'a b', true)).toEqual([[' ', 'a b']]);
    expect(count(diffLines('a  b', 'a b'))).toEqual({ added: 1, removed: 1 });
    expect(count(diffLines('a\r\nb', 'a\nb'))).toEqual({ added: 0, removed: 0 });
  });
  it('compares long texts whole (the demo stopped at 1,500 lines) and refuses texts that are wholly different past the limit', () => {
    const a = Array.from({ length: 50_000 }, (_, i) => `line ${i}`);
    const b = [...a]; b[30_000] = 'changed'; b.splice(45_000, 0, 'inserted');
    expect(count(diffLines(a.join('\n'), b.join('\n')))).toEqual({ added: 2, removed: 1 });
    const x = Array.from({ length: MAX_EDITS }, (_, i) => `x${i}`).join('\n'), y = Array.from({ length: MAX_EDITS }, (_, i) => `y${i}`).join('\n');
    expect(() => diffLines(x, y)).toThrow('too many to compare');
  });
  it('pipeline: two files or two texts; one file is an error', async () => {
    const e = (s: string) => new TextEncoder().encode(s);
    const r = await diff.pipeline(fakeCtx({}), [inFile('a.txt', e('x\ny'), 'text/plain'), inFile('b.txt', e('x\nz'), 'text/plain')], { changesOnly: true });
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toBe('- y\n+ z\n');
    expect(r.stats).toEqual({ added: 1, removed: 1 });
    expect((await diff.pipeline(fakeCtx({}), [], { a: 'same', b: 'same' })).message).toBe('No differences.');
    await expect(diff.pipeline(fakeCtx({}), [inFile('a.txt', e('x'), 'text/plain')], {})).rejects.toThrow('two files');
  });
});
