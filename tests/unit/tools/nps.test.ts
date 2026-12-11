import { describe, expect, it } from 'vitest';
import { calc, fmt, interval, note, nps, report } from '@/tools/nps/tool';
import { parseTable, SURVEY_SAMPLE } from '@/lib/table';
import { inFile, nodeCtx } from '../../helpers-tools';

const sample = parseTable(SURVEY_SAMPLE);

describe('NPS, CSAT and CES', () => {
  it('scores the sample by the textbook NPS formula: 9 promoters, 3 passives, 13 detractors of 25', () => {
    const r = report(sample, { metric: 'nps', col: 2, seg: 1 });
    const t = r.total!;
    expect([t.n, r.skipped]).toEqual([25, 0]);
    expect(t.parts.map(x => Math.round(x * 25))).toEqual([9, 3, 13]);
    expect(t.score).toBeCloseTo(-16);
    // 95% interval: 1.96 × √((p + d − (p − d)²) / n) with p = 0.36, d = 0.52
    expect(t.ci).toBeCloseTo(100 * 1.96 * Math.sqrt((0.88 - 0.0256) / 25), 6);
    expect(fmt('nps', t.score)).toBe('-16');
    expect(interval('nps', t)).toBe('-52 to +20');
    expect(r.label).toBe('region');
    expect(r.segments.map(([k, s]) => [k, s.n])).toEqual([['Sharjah', 5], ['Abu Dhabi', 12], ['Dubai', 8]]);
  });
  it('clamps NPS to ±100 and percentages to 0–100%', () => {
    const all = calc([10, 10, 9], 'nps')!;
    expect(all.score).toBe(100); expect(all.ci).toBe(0);
    expect(fmt('nps', 130)).toBe('+100'); expect(fmt('nps', -130)).toBe('-100'); expect(fmt('nps', 0.4)).toBe('0');
    expect(fmt('csat', 104)).toBe('100%'); expect(fmt('ces', -3)).toBe('0%');
    expect(calc([], 'nps')).toBeNull();
  });
  it('CSAT counts 4–5 of 5 and CES 5–7 of 7, with the mean and a proportion interval', () => {
    const c = calc([5, 4, 3, 2, 5], 'csat')!;
    expect(c.score).toBeCloseTo(60); expect(c.mean).toBeCloseTo(3.8); expect(c.max).toBe(5);
    expect(c.ci).toBeCloseTo(100 * 1.96 * Math.sqrt(0.6 * 0.4 / 5), 6);
    const e = calc([7, 5, 4, 1], 'ces')!;
    expect(e.score).toBeCloseTo(50); expect(e.max).toBe(7);
  });
  it('skips blank, non-numeric and out-of-range cells (the demo counted a blank NPS cell as 0, a detractor)', () => {
    const t = parseTable('score,team\n10,A\n,A\nn/a,B\n11,B\n-1,B\n0,B\n7.5,A\n');
    const r = report(t, { metric: 'nps', col: 0, seg: -1 });
    expect([r.total!.n, r.skipped]).toEqual([3, 4]);
    expect(r.segments.map(s => s[0])).toEqual(['All']);
    const c = report(t, { metric: 'csat', col: 0, seg: 1 });
    expect(c.total).toBeNull();
    expect(note(99)).toMatch(/^Under about 100/); expect(note(100)).toMatch(/^Segments whose/);
  });
  it('runs as a pipeline and exports the segment table as guarded CSV', async () => {
    const f = inFile('survey.csv', new TextEncoder().encode('who,score,branch\na,10,=HYPERLINK("x")\nb,3,Main\n'), 'text/csv');
    const r = await nps.pipeline(nodeCtx, [f], { metric: 'nps', col: 1, seg: 2 });
    expect(r.message).toBe('NPS 0 from 2 responses.');
    const csv = new TextDecoder().decode(r.files[0]!.bytes);
    expect(r.files[0]!.name).toBe('nps-by-segment.csv');
    // every cell starting with = + - @ is guarded (security check 7), signed scores included
    expect(csv).toContain(`"'=HYPERLINK(""x"")",1,'+100,'+100,'+100`);
    expect(csv).toContain(`Main,1,'-100,'-100,'-100`);
    await expect(nps.pipeline(nodeCtx, [f], { metric: 'csat', col: 0, seg: -1 })).rejects.toThrow('No values between 1 and 5');
    await expect(nps.pipeline(nodeCtx, [f], { metric: 'nps', col: 9, seg: -1 })).rejects.toThrow('Pick a column');
    await expect(nps.pipeline(nodeCtx, [f], { metric: 'x' as never, col: 1, seg: -1 })).rejects.toThrow();
    await expect(nps.pipeline(nodeCtx, [inFile('a.pdf', new Uint8Array(3), 'application/pdf')], { metric: 'nps', col: 1, seg: -1 })).rejects.toThrow('not a supported file');
  });
});
