// Accuracy of the brief → type and family matching on 40 held-out labelled briefs (Sebin, 2026-12-13, group 5).
// Targets: type ≥ 90% top-1 and ≥ 98% top-2; family the same, where the family is blink's when it is sure of the
// style and the recipe's default otherwise (what the form does).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { familyGuess, matchBrief, TYPE_WORDS, typeWords, withDecade, WORD_SCORE, type Match } from '@/engines/sitegen/match';
import { TYPE_IDS } from '@/engines/sitegen/types';

type B = { text: string; type: string; family: string; kind: string; cue: boolean };
const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const load = (f: string) => (JSON.parse(fs.readFileSync(`tests/fixtures/uigen/${f}`, 'utf8')) as { briefs: B[] }).briefs;

async function score(bs: B[]) {
  let t1 = 0, t2 = 0, f1 = 0, f2 = 0, sure = 0, c1 = 0, cn = 0;
  const miss: string[] = [];
  for (const b of bs) {
    const m = await matchBrief(b.text, x => model.embed(x));
    const ft = familyGuess(m);
    if (m.type[0]!.id === b.type) t1++; else miss.push(`type ${b.type}→${m.type[0]!.id}: ${b.text}`);
    if (m.type.slice(0, 2).some(x => x.id === b.type)) t2++;
    if (ft[0] === b.family) f1++; else miss.push(`family ${b.family}→${ft[0]}: ${b.text}`);
    if (ft.includes(b.family as never)) f2++;
    if (m.typeSure) sure++;
    if (b.cue) { cn++; if (m.familySure && m.family[0]!.id === b.family) c1++; }
  }
  const pct = (x: number, n = bs.length) => Math.round((x / n) * 1000) / 10;
  return { n: bs.length, type1: pct(t1), type2: pct(t2), fam1: pct(f1), fam2: pct(f2), typeSure: pct(sure), cueFam1: pct(c1, cn || 1), miss };
}

describe('brief matching accuracy', () => {
  it('fixtures: 40 held-out test briefs, a separate dev set, no overlap, every type covered', () => {
    const t = load('briefs-test.json'), d = load('briefs-dev.json'), x = load('briefs-mixed.json');
    expect(t).toHaveLength(40);
    expect(new Set(t.map(b => b.type)).size).toBe(12);
    const seen = new Set(t.map(b => b.text.toLowerCase()));
    for (const b of [...d, ...x]) expect(seen.has(b.text.toLowerCase()), b.text).toBe(false);
  });
  it('dev set (anchors were tuned on this one)', async () => {
    const r = await score(load('briefs-dev.json'));
    console.log('DEV', JSON.stringify({ ...r, miss: r.miss.length }), '\n' + r.miss.join('\n'));
  });
  it('mixed-language set (written before the type word list): same targets', async () => {
    const r = await score(load('briefs-mixed.json'));
    console.log('MIXED', JSON.stringify({ ...r, miss: r.miss.length }), '\n' + r.miss.join('\n'));
    expect([r.type1, r.type2]).toEqual([100, 100]);
  });
  it('type words: whole words only, Arabic prefixes taken off, no word in two types', () => {
    expect([...typeWords('عيادة أسنان')]).toEqual(['clinic']);
    expect([...typeWords('والمطعم')]).toEqual(['restaurant']);
    expect([...typeWords('بالمقهى')]).toEqual(['cafe']);
    expect([...typeWords('للجمعية الخيرية')]).toEqual(['nonprofit']);
    expect([...typeWords('dukaan for kapde')]).toEqual(['shop']);
    expect([...typeWords('Melanie draws comics; Dhabaland')].length).toBe(0);
    expect([...typeWords('sports club, coaching classes, souq')].length).toBe(0);
    const all = Object.values(TYPE_WORDS).flat().map(w => w.normalize('NFKC').toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(TYPE_WORDS).sort()).toEqual([...TYPE_IDS].sort());
    expect(WORD_SCORE).toBeGreaterThan(0.35);
  });
  it('a type word lifts the type above blink\'s guess; a decade lifts Retro; neither touches the rest', async () => {
    const ar = await matchBrief('جمعية to plant trees', x => model.embed(x));
    expect([ar.type[0]!.id, ar.typeSure]).toEqual(['nonprofit', true]);
    const d = await matchBrief('barber shop, 90\'s style', x => model.embed(x));
    expect([d.type[0]!.id, d.family[0]!.id, d.familySure]).toEqual(['salon', 'retro', true]);
    const m: Match = { type: [{ id: 'cafe', score: 0.5 }, { id: 'shop', score: 0.2 }], family: [{ id: 'boutique', score: 0.4 }, { id: 'retro', score: 0.1 }], typeSure: true, familySure: true };
    const hit = withDecade(m, 'coffee, 1970s look');
    expect(hit.type).toBe(m.type);
    expect(hit.family).toEqual([{ id: 'retro', score: 0.61 }, { id: 'boutique', score: 0.4 }]);
    for (const t of ['boeing 707s', 'sales up 70%', '1970', 'the 2020s', 'x70s']) expect(withDecade(m, t), t).toBe(m);
    for (const t of ['70s', "80's diner", '1960s', 'a 90’s vibe', '(50s)']) expect(withDecade(m, t).family[0]!.id, t).toBe('retro');
  });
  it('test set: type ≥ 90% top-1 and ≥ 98% top-2; family the same', async () => {
    const r = await score(load('briefs-test.json'));
    console.log('TEST', JSON.stringify({ ...r, miss: r.miss.length }), '\n' + r.miss.join('\n'));
    expect(r.type1).toBeGreaterThanOrEqual(90);
    expect(r.type2).toBeGreaterThanOrEqual(98);
    expect(r.fam1).toBeGreaterThanOrEqual(90);
    expect(r.fam2).toBeGreaterThanOrEqual(98);
  });
});
