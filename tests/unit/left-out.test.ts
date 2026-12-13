import { describe, expect, it } from 'vitest';
import { leftOut } from '@/core/left-out';

const f = (name: string) => new File(['x'], name);
const isPdf = (x: File) => x.name.endsWith('.pdf');

describe('leftOut', () => {
  it('keeps the files the tool takes and has no message when nothing is left out', () => {
    expect(leftOut([f('a.pdf'), f('b.pdf')], isPdf, 'a PDF')).toEqual({ keep: [f('a.pdf'), f('b.pdf')], message: null });
  });
  it('names one file left out', () => {
    const r = leftOut([f('a.pdf'), f('notes.txt')], isPdf, 'a PDF');
    expect(r.keep.map(x => x.name)).toEqual(['a.pdf']);
    expect(r.message).toBe('notes.txt is not a PDF, so it was left out.');
  });
  it('names two or three, and counts the rest past three', () => {
    expect(leftOut([f('a.txt'), f('b.doc')], isPdf, 'a PDF').message).toBe('a.txt and b.doc are not a PDF, so they were left out.');
    expect(leftOut([f('a.txt'), f('b.doc'), f('c.png')], isPdf, 'a PDF').message).toBe('a.txt, b.doc and c.png are not a PDF, so they were left out.');
    expect(leftOut(['a', 'b', 'c', 'd', 'e'].map(n => f(n + '.txt')), isPdf, 'a PDF').message).toBe('a.txt, b.txt, c.txt and 2 more are not a PDF, so they were left out.');
  });
});
