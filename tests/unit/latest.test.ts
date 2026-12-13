import { describe, expect, it } from 'vitest';
import { latestOnly } from '@/core/latest';

describe('latestOnly', () => {
  it('keeps only the newest ticket: a sample that arrives after a dropped file is dropped', () => {
    const l = latestOnly();
    const sample = l.next(), dropped = l.next();
    expect(l.isLatest(sample)).toBe(false);
    expect(l.isLatest(dropped)).toBe(true);
  });
  it('two files dropped quickly: only the second counts', () => {
    const l = latestOnly();
    const a = l.next(), b = l.next();
    expect([l.isLatest(a), l.isLatest(b)]).toEqual([false, true]);
  });
  it('a lone load is the latest', () => {
    const l = latestOnly();
    expect(l.isLatest(l.next())).toBe(true);
  });
});
