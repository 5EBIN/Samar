// Website maker text placement (Sebin, item 1, 2026-12-15): cue-word rules, then a softmax head over blink-8M, else
// "Choose". Gate: precision ≥ 95% on the blocks placed automatically, on a held-out set committed before its first run.
// Coverage is reported, with no minimum. History, kept honest:
// - v3 (1fc04d8, 2338412) first run (14d1f0e): sections 92.7% (51/55, coverage 87.3%), routing 93.0% (53/57, coverage
//   95%). Failed. Then: 87 more dev items, threshold raised to 98% CV precision, two cue fixes. v3 is printed only now.
// - v4 (2228ce3, committed before its first run): sections 95.1% (39/41, coverage 65.1%), routing 92.5% (37/40,
//   coverage 66.7%). Failed. Then (Sebin, round 13): the "across the road" visit rule now needs "we"/"us" first or the
//   text to open with it, and a staff word after "from"/"by"/"of"/"with" no longer means team. v4 is printed only now.
// - v5 (2ffbdd5, committed after those two fixes, before its first run) was the gate until the interim upgrade.
// - v6 (6354cd5, 153 new hand-written items over 26 business types, 83% from types not in training, committed and
//   pushed before its first run; Sebin, interim upgrade Part 3) is the gate from 2026-12-17. Precision is reported with
//   a 95% Wilson interval. v5 keeps its own two tests below.
// This replaces the two 90% tests in route-accuracy.test.ts (Sebin's ruling: the gate measures what is placed unseen,
// and anything not sure is shown as "Choose" instead of placed). v1, v2 and the dev sets are printed only.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shippedFlags as flags } from '@/lib/flags';
import { buildStaticModel } from '@/engines/static-embed';
import { content } from '@/engines/sitegen/gen';
import { loadTextHead } from '@/engines/textheads/heads';
import { placeBlock, type Heads } from '@/engines/sitegen/place';
import { PAGE_SETS, type PageKind, type TextType } from '@/engines/sitegen/route';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';
import HEADS from '@/engines/sitegen/heads.json';

// The Website maker reads text with blink-8M-lite since the interim upgrade (Part 2), so the gate measures that.
const DIR = 'public/models/v1/blink-8M-lite';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const heads: Heads = { section: loadTextHead(HEADS.section), page: loadTextHead(HEADS.page) };
const load = <T,>(f: string) => (JSON.parse(fs.readFileSync(`tests/fixtures/sitemaker/${f}`, 'utf8')) as { items: T[] }).items;
type S = { text: string; type: TextType };
type R = { text: string; set: 'cafe' | 'clinic'; page: PageKind };
// Each set's own item names (the full briefs of the contact sheets) are cue words for its offer page.
const ITEMS: Record<R['set'], string[]> = { cafe: content({ ...CAFE.opts, extra: CAFE.extra }).items.map(x => x.name), clinic: content({ ...CLINIC.opts, extra: CLINIC.extra }).items.map(x => x.name) };

/** 95% Wilson score interval for k right out of n, in percent. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 100];
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.round(((c - r) / d) * 1000) / 10, Math.round(((c + r) / d) * 1000) / 10];
}
type Score = { n: number; placed: number; right: number; rule: string; model: string; precision: number; coverage: number; miss: string[] };
function score(got: { by: string; label: string | null }[], want: string[], texts: string[]): Score {
  const placed = got.filter(g => g.label), right = placed.filter(g => g.label === want[got.indexOf(g)]);
  const part = (by: string) => { const a = got.map((g, i) => ({ g, i })).filter(x => x.g.by === by); return `${a.filter(x => x.g.label === want[x.i]).length}/${a.length}`; };
  return { n: got.length, placed: placed.length, right: right.length, rule: part('rule'), model: part('model'),
    precision: placed.length ? Math.round((right.length / placed.length) * 1000) / 10 : 100, coverage: Math.round((placed.length / got.length) * 1000) / 10,
    miss: got.flatMap((g, i) => (g.label && g.label !== want[i] ? [`${want[i]}→${g.label} (${g.by}): ${texts[i]}`] : [])) };
}
function sections(xs: S[]) {
  const vs = model.embed(xs.map(x => x.text));
  return score(xs.map((x, i) => { const p = placeBlock(x.text, vs[i]!, ['home'], heads); return { by: p.typeBy, label: p.type }; }), xs.map(x => x.type), xs.map(x => x.text));
}
function routing(xs: R[]) {
  const vs = model.embed(xs.map(x => x.text));
  return score(xs.map((x, i) => { const p = placeBlock(x.text, vs[i]!, PAGE_SETS[x.set], heads, ITEMS[x.set]); return { by: p.pageBy, label: p.page }; }), xs.map(x => x.page), xs.map(x => x.text));
}
const show = (name: string, s: Score) => console.log(`${name}: precision ${s.precision}% (${s.right}/${s.placed} placed, 95% CI ${wilson(s.right, s.placed).join('–')}%), coverage ${s.coverage}% of ${s.n}; rules ${s.rule}, model ${s.model}${s.miss.length ? '\n  ' + s.miss.join('\n  ') : ''}`);

describe('Website maker text placement (rules, then a blink-8M head, else Choose)', () => {
  it('v5 sets: sizes and no overlap with any earlier set', () => {
    const s = load<S>('sections-test-v5.json'), r = load<R>('routing-test-v5.json');
    expect(s.length).toBe(63); expect(r.length).toBe(60);
    const seen = new Set([...s, ...r].map(x => x.text.toLowerCase()));
    for (const f of ['sections-dev.json', 'routing-dev.json', 'sections-test-v1.json', 'routing-test-v1.json', 'sections-test.json', 'routing-test.json', 'sections-test-v3.json', 'routing-test-v3.json', 'sections-test-v4.json', 'routing-test-v4.json'])
      for (const x of load<{ text: string }>(f)) expect(seen.has(x.text.toLowerCase()), x.text).toBe(false);
  });
  it('dev, v1, v2, v3 and v4 sets (printed only)', () => {
    show('SECTIONS v4', sections(load('sections-test-v4.json'))); show('ROUTING v4', routing(load('routing-test-v4.json')));
    show('SECTIONS v3', sections(load('sections-test-v3.json'))); show('ROUTING v3', routing(load('routing-test-v3.json')));
    show('SECTIONS dev', sections(load('sections-dev.json'))); show('ROUTING dev', routing(load('routing-dev.json')));
    show('SECTIONS v1', sections(load('sections-test-v1.json'))); show('ROUTING v1', routing(load('routing-test-v1.json')));
    show('SECTIONS v2', sections(load('sections-test.json'))); show('ROUTING v2', routing(load('routing-test.json')));
  });
  // The gate blocks only while the Website maker flag is on (Sebin, 2026-12-15): with the flag off the feature is hidden
  // from the site and these two print their result; turning the flag on makes them fail again below 95%.
  const gate = (p: number) => { if (flags.sitemaker) expect(p).toBeGreaterThanOrEqual(95); else if (p < 95) console.log(`REPORT ONLY (flag off): ${p}% < 95%`); };
  it(`v5 sections: precision ≥ 95% on auto-placed blocks${flags.sitemaker ? '' : ' (report-only, flag off)'}`, () => {
    const s = sections(load('sections-test-v5.json')); show('SECTIONS v5', s);
    gate(s.precision);
  });
  it(`v5 routing: precision ≥ 95% on auto-placed blocks${flags.sitemaker ? '' : ' (report-only, flag off)'}`, () => {
    const s = routing(load('routing-test-v5.json')); show('ROUTING v5', s);
    gate(s.precision);
  });

  type S6 = S & { biz: string }; type R6 = R & { biz: string };
  const SEEN = new Set(['cafe', 'clinic']);
  it('v6 sets: sizes, ten or more business types, 40% or more not in training, no overlap with any earlier set', () => {
    const s = load<S6>('sections-test-v6.json'), r = load<R6>('routing-test-v6.json'), all = [...s, ...r];
    expect(s.length).toBe(81); expect(r.length).toBe(72);
    expect(new Set(all.map(x => x.biz)).size).toBeGreaterThanOrEqual(10);
    expect(all.filter(x => !SEEN.has(x.biz)).length / all.length).toBeGreaterThanOrEqual(0.4);
    const seen = new Set(all.map(x => x.text.toLowerCase()));
    expect(seen.size).toBe(all.length);
    for (const f of fs.readdirSync('tests/fixtures/sitemaker').filter(f => f.endsWith('.json') && !f.includes('v6') && !f.includes('parity')))
      for (const x of load<{ text: string }>(f)) expect(seen.has(x.text.toLowerCase()), `${f}: ${x.text}`).toBe(false);
  });
  const split = (name: string, xs: { biz: string }[], f: (ys: never[]) => Score) => {
    const a = xs.filter(x => SEEN.has(x.biz)), b = xs.filter(x => !SEEN.has(x.biz));
    show(`${name} (types in training)`, f(a as never[])); show(`${name} (types not in training)`, f(b as never[]));
  };
  it(`v6 sections: precision ≥ 95% on auto-placed blocks${flags.sitemaker ? '' : ' (report-only, flag off)'}`, () => {
    const xs = load<S6>('sections-test-v6.json'), s = sections(xs); show('SECTIONS v6', s); split('SECTIONS v6', xs, sections as never);
    gate(s.precision);
  });
  it(`v6 routing: precision ≥ 95% on auto-placed blocks${flags.sitemaker ? '' : ' (report-only, flag off)'}`, () => {
    const xs = load<R6>('routing-test-v6.json'), s = routing(xs); show('ROUTING v6', s); split('ROUTING v6', xs, routing as never);
    gate(s.precision);
  });
});
