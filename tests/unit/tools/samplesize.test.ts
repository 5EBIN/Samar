import { describe, expect, it } from 'vitest';
import { compute, DEFAULTS, explain, fromForm, samplesize } from '@/tools/samplesize/tool';
import { nodeCtx } from '../../helpers-tools';

describe('Sample size calculator', () => {
  it('gives the textbook answers: 385 at 95% ±5%, 351 for 4,000 people, and the margin for 250 responses', () => {
    expect(compute(DEFAULTS)).toEqual({ needed: 385, invite: 1925, margin: expect.closeTo(1.96 * Math.sqrt(0.25 / 250) * 100, 9) });
    expect(compute({ ...DEFAULTS, population: 4000 }).needed).toBe(351);
    expect(compute({ ...DEFAULTS, confidence: '99' }).needed).toBe(664);
    expect(compute({ ...DEFAULTS, confidence: '90', margin: 3 }).needed).toBe(752);
    expect(compute({ ...DEFAULTS, share: 10 }).needed).toBe(139);
    // finite-population correction on the margin: everyone answered → no sampling error
    expect(compute({ ...DEFAULTS, population: 250, have: 250 }).margin).toBe(0);
  });
  it('reads the form as the demo did: blanks fall back to defaults and values stay in range', () => {
    expect(fromForm({ confidence: '95', margin: '', population: '', share: '', rate: '', have: '' })).toEqual({ ...DEFAULTS, have: 1 });
    expect(fromForm({ confidence: 'evil', margin: '999', population: '-5', share: '150', rate: '0', have: '2.7' })).toEqual({ confidence: '95', margin: 50, population: 0, share: 99, rate: 20, have: 2 });
  });
  it('explains the result in words', async () => {
    const o = { ...DEFAULTS, population: 4000 };
    expect(explain(o, compute(o))).toBe('With 351 responses, a result of 50% means the true value is within ±5.0 points, 95% of the time, for a population of 4,000. This assumes a random sample; self-selected responses can be biased whatever the size.');
    const r = await samplesize.pipeline(nodeCtx, [], DEFAULTS);
    expect(r.stats).toMatchObject({ needed: 385, invite: 1925 });
    await expect(samplesize.pipeline(nodeCtx, [], { ...DEFAULTS, margin: 0 })).rejects.toThrow();
  });
});
