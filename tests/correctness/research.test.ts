// Part 5 (group 10/11): research tools against references.
// - NPS, CSAT and CES and their 95% intervals: hand-worked cases, then 50 random data sets against an independent
//   Python computation of the textbook formulas (NPS variance (p + d − (p − d)²) / n; top-box proportion with a Wald interval).
// - Sample size: Cochran's formula with the finite-population correction, against the standard published table values.
// - Feedback analyser: 100 hand-labelled reviews (fixtures/reviews.ts); accuracy on what it labels, and the share marked Unsure.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { parseTable } from '@/lib/table';
import { rowsToCsv } from '@/lib/csv';
import { calc, report, type Metric } from '@/tools/nps/tool';
import { compute, DEFAULTS } from '@/tools/samplesize/tool';
import { analyse } from '@/tools/survtext/tool';
import { fakeCtx, nodeCtx } from '../helpers-tools';
import { REVIEWS } from './fixtures/reviews';
import { REVIEWS_TEST } from './fixtures/reviews-test';
import { REVIEWS_TEST_V2 } from './fixtures/reviews-test-v2';
import HEAD_JSON from '@/tools/survtext/head.json';
import { recorder, timed } from './record';

const rec = recorder('research');
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

describe('NPS, CSAT and CES', () => {
  it('matches hand-worked results and an independent Python computation on 50 random data sets', () => {
    const bad: string[] = [];
    // Hand-worked: 5 promoters, 2 passives, 3 detractors of 10 → NPS +20; CI 1.96·√((0.5+0.3−0.2²)/10) = 54.03.
    const n1 = calc([10, 10, 9, 8, 7, 6, 5, 0, 9, 10], 'nps')!;
    if (!close(n1.score, 20) || !close(n1.ci, 1.96 * Math.sqrt(0.76 / 10) * 100)) bad.push(`NPS hand case gave ${n1.score} ± ${n1.ci}`);
    const c1 = calc([5, 4, 3, 5, 2], 'csat')!; // 3 of 5 are 4 or 5 → 60%
    if (!close(c1.score, 60) || !close(c1.mean!, 3.8)) bad.push(`CSAT hand case gave ${c1.score}, mean ${c1.mean}`);
    const e1 = calc([7, 6, 5, 4, 1], 'ces')!; // 3 of 5 are 5 or more → 60%, mean 4.6
    if (!close(e1.score, 60) || !close(e1.mean!, 4.6)) bad.push(`CES hand case gave ${e1.score}, mean ${e1.mean}`);
    if (calc([], 'nps') !== null) bad.push('empty list did not give null');
    // Random data sets, seeded.
    let s = 7;
    const rnd = (k: number) => { s = (s * 16807) % 2147483647; return s % k; };
    const sets: { m: Metric; v: number[] }[] = [];
    for (let i = 0; i < 50; i++) {
      const m = (['nps', 'csat', 'ces'] as const)[i % 3]!, [lo, hi] = m === 'nps' ? [0, 10] : m === 'csat' ? [1, 5] : [1, 7];
      sets.push({ m, v: Array.from({ length: 5 + rnd(400) }, () => lo + rnd(hi - lo + 1)) });
    }
    const py = spawnSync('python3', ['-I', '-c', `
import json,sys,math
out=[]
for d in json.load(sys.stdin):
    v=d['v']; n=len(v)
    if d['m']=='nps':
        p=sum(1 for x in v if x>=9)/n; q=sum(1 for x in v if x<=6)/n
        out.append([100*(p-q), 100*1.96*math.sqrt(max(0,p+q-(p-q)**2)/n)])
    else:
        top=4 if d['m']=='csat' else 5
        p=sum(1 for x in v if x>=top)/n
        out.append([100*p, 100*1.96*math.sqrt(p*(1-p)/n), sum(v)/n])
print(json.dumps(out))`], { input: JSON.stringify(sets), encoding: 'utf8' });
    if (py.status) throw new Error(py.stderr);
    const ref = JSON.parse(py.stdout) as number[][];
    sets.forEach((d, i) => {
      const r = calc(d.v, d.m)!, e = ref[i]!;
      if (!close(r.score, e[0]!, 1e-9) || !close(r.ci, e[1]!, 1e-9) || (e[2] !== undefined && !close(r.mean!, e[2], 1e-9)))
        bad.push(`${d.m} set ${i}: ${r.score} ± ${r.ci} vs ${e[0]} ± ${e[1]}`);
    });
    // Through the file reader: off-scale and blank cells are skipped and counted.
    const t = parseTable(rowsToCsv([['id', 'score'], ['a', '10'], ['b', ''], ['c', '11'], ['d', '6'], ['e', 'n/a'], ['f', '9']]));
    const r = report(t, { metric: 'nps', col: 1, seg: -1 });
    if (r.total!.n !== 3 || r.skipped !== 3 || r.offScale !== 1 || !close(r.total!.score, 100 * (2 / 3 - 1 / 3))) bad.push(`report: n ${r.total!.n}, skipped ${r.skipped}, off ${r.offScale}`);
    rec({ tool: 'NPS, CSAT and CES calculator', check: 'scores, means and 95% intervals vs hand-worked cases and an independent Python computation', inputs: 54, pass: 54 - bad.length, fail: bad.length, example: bad.slice(0, 3).join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});

describe('sample size', () => {
  it('matches the standard table (Cochran, finite-population correction)', () => {
    // [confidence, margin %, population (0 = very large), expected responses]; values from the usual published tables.
    const TABLE: [('90' | '95' | '99'), number, number, number][] = [
      ['95', 5, 0, 385], ['95', 3, 0, 1068], ['95', 1, 0, 9604], ['99', 5, 0, 664], ['90', 5, 0, 271],
      ['95', 5, 100, 80], ['95', 5, 500, 218], ['95', 5, 1000, 278], ['95', 5, 5000, 357], ['95', 5, 10000, 370],
      ['95', 5, 100000, 383], ['99', 1, 0, 16590], ['90', 10, 0, 68], ['95', 10, 0, 97],
    ];
    const bad: string[] = [];
    for (const [confidence, margin, population, want] of TABLE) {
      const r = compute({ ...DEFAULTS, confidence, margin, population, share: 50 });
      if (r.needed !== want) bad.push(`${confidence}% ±${margin}% N=${population || '∞'}: ${r.needed}, table ${want}`);
    }
    // Margin for responses already in: 250 responses, very large population → 1.96·√(0.25/250) = 6.2 points.
    const m = compute({ ...DEFAULTS, have: 250 }).margin;
    if (!close(m, 1.96 * Math.sqrt(0.25 / 250) * 100, 1e-9)) bad.push(`margin for 250 responses: ${m}`);
    // Invitations: 385 needed at a 20% response rate → 1925.
    if (compute(DEFAULTS).invite !== 1925) bad.push(`invite ${compute(DEFAULTS).invite}`);
    rec({ tool: 'Sample size calculator', check: 'responses needed vs the standard table; margin for responses in; invitations', inputs: TABLE.length + 2, pass: TABLE.length + 2 - bad.length, fail: bad.length, example: bad.join('; ') || undefined, note: 'Krejcie and Morgan\'s table differs by 1 for some populations (it uses χ² = 3.841 and N − 1); the tool follows Cochran.' });
    expect(bad).toEqual([]);
  });
});

describe('feedback and review analyser', () => {
  const DIR = 'public/models/v1/blink-8M';
  const w = fs.readFileSync(`${DIR}/model.safetensors`);
  const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
  const embedCtx = fakeCtx({ 'static-embed:embed': i => ({ vectors: model.embed(i.texts as string[]), dim: model.dim }) }, []);
  const table = parseTable(rowsToCsv([['comment'], ...REVIEWS.map(r => [r[0]])]));
  const want = { P: 'Positive', N: 'Negative', M: 'Unsure' } as const;

  const score = async (set: [string, 'P' | 'N' | 'M'][], meaning: boolean) => {
    const tb = parseTable(rowsToCsv([['comment'], ...set.map(r => [r[0]])]));
    const { v: a, ms } = await timed(() => analyse(meaning ? embedCtx : nodeCtx, tb, { col: 0, seg: -1, meaning }));
    expect(a.comments).toHaveLength(set.length);
    let labelled = 0, right = 0, unsure = 0, exact = 0;
    const wrong: string[] = [];
    a.comments.forEach((c, i) => {
      const [text, l] = set[i]!;
      if (c.label === want[l]) exact++;
      if (c.label === 'Unsure') { unsure++; return; }
      labelled++;
      if (c.label === want[l]) right++; else wrong.push(`"${text}" (${l}) → ${c.label}`);
    });
    return { right, labelled, unsure, exact, wrong, ms, acc: right / labelled, n: set.length };
  };
  const line = (r: Awaited<ReturnType<typeof score>>) =>
    `${r.right}/${r.labelled} right where it picks a side (${(r.acc * 100).toFixed(0)}%), ${Math.round((r.unsure / r.n) * 100)}% Unsure, ${r.exact}/${r.n} exact including mixed → Unsure`;

  // The 100 train the review head (scripts/survtext/head.train.ts), so with the meaning check on their score is
  // in-sample; the cross-validated figure from training is what counts for them, and the fresh 50 confirm it.
  it.each([['VADER alone', false], ['VADER and the meaning check', true]] as const)('labels 100 hand-labelled reviews (%s)', async (name, meaning) => {
    const r = await score(REVIEWS, meaning);
    const cv = HEAD_JSON.cv;
    const note = meaning ? ` (training set; cross-validated over all ${cv.of}: ${Math.round(cv.precision * cv.picked)}/${cv.picked} right, ${Math.round((cv.unsure / cv.of) * 100)}% Unsure)` : '';
    console.log(`${name} on 100: ${line(r)}${note}\n  ${r.wrong.join('\n  ')}`);
    rec({ tool: `Feedback and review analyser (${name})`, check: `100 hand-labelled reviews: ${line(r)}${note}`, inputs: 100, pass: r.right, fail: r.labelled - r.right, ms: r.ms, example: r.wrong.slice(0, 3).join('; ') || undefined });
    // Bars set before the first run (group 11): a side, when given, is right at least 85% of the time.
    expect(r.acc).toBeGreaterThanOrEqual(0.85);
  });
  // Sebin, item 3 (2026-12-15): ≥ 95% right when it picks a side and ≤ 35% Unsure, confirmed on a fresh 50-review set
  // committed before its first run (reviews-test.ts).
  it.each([['VADER alone', false], ['VADER and the meaning check', true]] as const)('labels 50 fresh reviews (%s)', async (name, meaning) => {
    const r = await score(REVIEWS_TEST, meaning);
    console.log(`${name} on fresh 50: ${line(r)}\n  ${r.wrong.join('\n  ')}`);
    rec({ tool: `Feedback and review analyser (${name})`, check: `50 fresh reviews: ${line(r)}`, inputs: 50, pass: r.right, fail: r.labelled - r.right, ms: r.ms, example: r.wrong.slice(0, 3).join('; ') || undefined });
    if (meaning) { expect(r.acc).toBeGreaterThanOrEqual(0.95); expect(r.unsure / r.n).toBeLessThanOrEqual(0.35); }
  });
  // Sebin, round 13 answer 3 (2026-12-16): same bars, on a second fresh set (60) committed before the retrained head and
  // the new Unsure rule existed, and before its first run (reviews-test-v2.ts).
  it.each([['VADER alone', false], ['VADER and the meaning check', true]] as const)('labels 60 fresh reviews, v2 (%s)', async (name, meaning) => {
    const r = await score(REVIEWS_TEST_V2, meaning);
    console.log(`${name} on fresh 60 (v2): ${line(r)}\n  ${r.wrong.join('\n  ')}`);
    rec({ tool: `Feedback and review analyser (${name})`, check: `60 fresh reviews (v2): ${line(r)}`, inputs: 60, pass: r.right, fail: r.labelled - r.right, ms: r.ms, example: r.wrong.slice(0, 3).join('; ') || undefined });
    if (meaning) { expect(r.acc).toBeGreaterThanOrEqual(0.95); expect(r.unsure / r.n).toBeLessThanOrEqual(0.35); }
  });
});
