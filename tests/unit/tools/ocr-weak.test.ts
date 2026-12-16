import { describe, expect, it } from 'vitest';
import { weakMarks, weakPieces } from '@/tools/ocr/weak';

// Sebin 12-16 item a: weak words are shown (faded, with a tooltip), never hidden or replaced; the text itself is unchanged.
describe('weak words in the OCR result view', () => {
  const w = (text: string, conf: number) => ({ text, conf });
  it('marks the words under 60% where they stand in the text, in read order or not', () => {
    const text = 'Name: Ravi Kumar\nDOB 01/02/1990 (may be 0)';
    const words = [w('DOB', 91), w('01/02/1990', 41), w('Name:', 95), w('Ravi', 58.6), w('Kumar', 60)];
    const m = weakMarks(text, words);
    expect(m.map(x => text.slice(x.start, x.end))).toEqual(['Ravi', '01/02/1990']);
    expect(m.map(x => x.conf)).toEqual([59, 41]);
  });
  it('matches a repeated word to its own read, and leaves notes unmarked', () => {
    const text = 'the cat the dog';
    const m = weakMarks(text, [w('the', 95), w('cat', 90), w('the', 30), w('dog', 90)]);
    expect(m).toEqual([{ start: 8, end: 11, conf: 30 }]);
  });
  it('the pieces put back together are exactly the text', () => {
    const text = 'alpha beta gamma';
    const p = weakPieces(text, [{ start: 6, end: 10, conf: 40 }]);
    expect(p.map(x => x.text).join('')).toBe(text);
    expect(p).toEqual([{ text: 'alpha ' }, { text: 'beta', conf: 40 }, { text: ' gamma' }]);
  });
});
