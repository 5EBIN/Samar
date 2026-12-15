// Accuracy of the Website maker's text matching (Sebin, 2026-12-15, group 11 part 6B/6C): section types and page
// routing, each on a 40-item labelled set. Target ≥ 90% each. History, kept honest:
// - v1 test sets (450a80d) were committed before the first run. First run: 45% / 22.5%. After tuning on the dev sets
//   only: 85% / 75%. Their misses were then seen, so v1 is printed only from here on.
// - v2 test sets (c0d5f68) were written after tuning and committed before their first run; they were the gate until
//   Sebin's ruling of 2026-12-15 13:02 replaced both 90% tests with tests/unit/sitegen/place-accuracy.test.ts
//   (cue rules, then softmax heads; precision ≥ 95% on auto-placed blocks on a fresh held-out set). This file now
//   prints the old anchor matcher's numbers only.
// The dev sets are printed only; the anchors are tuned on them.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { content } from '@/engines/sitegen/gen';
import { PAGE_SETS, pickType, routeExtras, scoreTexts, siteText, type PageKind, type PageText, type TextType } from '@/engines/sitegen/route';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const embed = (x: string[]) => model.embed(x);
const load = <T,>(f: string) => (JSON.parse(fs.readFileSync(`tests/fixtures/sitemaker/${f}`, 'utf8')) as { items: T[] }).items;
type S = { text: string; type: TextType };
type R = { text: string; set: 'cafe' | 'clinic'; page: PageKind };

async function sections(xs: S[]) {
  const sc = await scoreTexts(xs.map(x => x.text), embed);
  const got = xs.map((x, i) => pickType(x.text, sc[i]!, 'home'));
  const ok = got.filter((g, i) => g.type === xs[i]!.type).length;
  const blink = got.map((g, i) => ({ g, x: xs[i]! })).filter(y => y.g.by !== 'rule');
  return { pct: Math.round(ok / xs.length * 1000) / 10, blinkOnly: `${blink.filter(y => y.g.type === y.x.type).length}/${blink.length}`,
    miss: got.flatMap((g, i) => (g.type === xs[i]!.type ? [] : [`${xs[i]!.type}→${g.type} (${g.by} ${g.score}): ${xs[i]!.text}`])) };
}
/** Each text routed on its own (one piece at a time, so the per-page cap plays no part in the accuracy figure). */
// Each set's site is the matching full brief from the contact sheets, so a page's anchors include its own words.
const SITE: Record<R['set'], PageText> = { cafe: siteText(content({ ...CAFE.opts, extra: CAFE.extra })), clinic: siteText(content({ ...CLINIC.opts, extra: CLINIC.extra })) };
async function routing(xs: R[]) {
  const got: ReturnType<typeof routeExtras>[number][] = [];
  for (const x of xs) { const [s] = await scoreTexts([x.text], embed, SITE[x.set]); got.push(routeExtras([s!], [x.text], PAGE_SETS[x.set])[0]!); }
  const ok = got.filter((g, i) => g.page === xs[i]!.page).length, asked = got.filter(g => !g.page).length;
  return { pct: Math.round(ok / xs.length * 1000) / 10, asked, miss: got.flatMap((g, i) => (g.page === xs[i]!.page ? [] : [`${xs[i]!.set} ${xs[i]!.page}→${g.page} (${g.score}): ${xs[i]!.text}`])) };
}

describe('Website maker text matching (blink-8M, text only)', () => {
  it('fixtures: 40 test items each, no overlap with the dev sets', () => {
    const s = load<S>('sections-test.json'), r = load<R>('routing-test.json');
    expect(s).toHaveLength(40); expect(r).toHaveLength(40);
    const seen = new Set([...s, ...r].map(x => x.text.toLowerCase()));
    for (const x of [...load<S>('sections-dev.json'), ...load<R>('routing-dev.json'), ...load<S>('sections-test-v1.json'), ...load<R>('routing-test-v1.json')])
      expect(seen.has(x.text.toLowerCase()), x.text).toBe(false);
  });
  it('section types: dev set (printed)', async () => { const r = await sections(load('sections-dev.json')); console.log('SEC DEV', r.pct, r.blinkOnly, '\n' + r.miss.join('\n')); });
  it('section types: v2 test set (printed; gate replaced by place-accuracy)', async () => {
    const r = await sections(load('sections-test.json'));
    console.log('SEC TEST', r.pct, 'blink-only', r.blinkOnly, '\n' + r.miss.join('\n'));
  });
  it('v1 test sets, seen (printed)', async () => {
    const a = await sections(load('sections-test-v1.json')), b = await routing(load('routing-test-v1.json'));
    console.log('V1 SEC', a.pct, 'V1 ROUTE', b.pct, '\n' + [...a.miss, ...b.miss].join('\n'));
  });
  it('page routing: dev set (printed)', async () => { const r = await routing(load('routing-dev.json')); console.log('ROUTE DEV', r.pct, '\n' + r.miss.join('\n')); });
  it('page routing: v2 test set (printed; gate replaced by place-accuracy)', async () => {
    const r = await routing(load('routing-test.json'));
    console.log('ROUTE TEST', r.pct, 'asked', r.asked, '\n' + r.miss.join('\n'));
  });
});
