// Business types and recipes; free-text matching with blink-8M (Sebin, 2026-12-13, group 3).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { available, build, content, missing, page, toHtml, type CsvContent, type Img } from '@/engines/sitegen/gen';
import { anchorTexts, clauses, FAMILY_ANCHORS, matchBrief, rank, SURE, TYPE_ANCHORS } from '@/engines/sitegen/match';
import { FAMILIES, FAMILY_IDS, keepsOrder, MACRO_IDS, RECIPES } from '@/engines/sitegen/recipes';
import { DEFAULTS, familyFor, generate, TONE_FAMILY, uigen } from '@/tools/uigen/tool';
import { SAMPLES, TYPE_IDS, type TypeId } from '@/engines/sitegen/types';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const embed = (t: string[]) => model.embed(t);
const px: Img = { src: 'data:image/png;base64,iVBORw0KGgo=', w: 800, h: 600, alt: '' };
const PROOF: CsvContent = {
  feats: [], stats: [['4.9', 'rating'], ['12', 'years']], quotes: [['Great.', 'Mina A.', ''], ['Lovely.', 'Jon B.', '']],
  plans: [['Basic', '10', 'One', ['A']], ['Plus', '20', 'Five', ['A', 'B']]], faqs: [['How?', 'Easily.'], ['When?', 'Daily.']], logos: ['Alpha', 'Beta'],
};
/** A brief that fills every section, for one type. */
const full = (t: TypeId, goal = SAMPLES[t].goal) => content({
  type: t, name: SAMPLES[t].name, tag: SAMPLES[t].tag, sub: SAMPLES[t].sub, features: SAMPLES[t].feats.map(f => f.join(': ')).join('\n'), goal,
  items: 'One | 10\nTwo | 20\nThree | 30\nFour | 40', audience: 'Everyone nearby.', hours: 'Daily: 8–6', area: 'Old Town', phone: '+971 4 123 4567',
  photos: [px, px, px], extra: PROOF,
});

describe('recipes', () => {
  it('one recipe per business type, naming only known sections, shapes and families', () => {
    expect(Object.keys(RECIPES).sort()).toEqual([...TYPE_IDS].sort());
    expect(TYPE_IDS).toHaveLength(12);
    expect(FAMILY_IDS).toHaveLength(10);
    expect(MACRO_IDS.length).toBeGreaterThanOrEqual(15);
    const parts = ['logos', 'about', 'stats', 'feat', 'items', 'gallery', 'quote', 'price', 'faq', 'visit'];
    for (const [t, r] of Object.entries(RECIPES)) {
      for (const k of [...r.required, ...r.order.flat()]) expect(parts, t).toContain(k);
      expect(r.macros.length, t).toBeGreaterThanOrEqual(3);
      for (const m of r.macros) expect(MACRO_IDS).toContain(m);
      expect(r.fams.length, t).toBeGreaterThanOrEqual(2);
      for (const f of r.fams) expect(FAMILY_IDS).toContain(f);
      // The order rules never contradict each other.
      for (const [a, b] of r.order) expect(r.order.some(([x, y]) => x === b && y === a), `${t}: ${a}/${b}`).toBe(false);
    }
  });
  it.each([...TYPE_IDS])('%s: six pages, every required section the brief fills, every order rule kept', t => {
    const r = RECIPES[t];
    for (const goal of t === 'saas' || t === 'gym' || t === 'shop' ? ['sell', 'lead'] as const : [SAMPLES[t].goal]) {
      const c = full(t, goal), av = available(c);
      for (const f of ['clean', 'editorial', 'bold'] as const) {
        const cs = build(f, c, 7);
        expect(cs.length, `${t} ${f}`).toBe(6);
        for (const x of cs) {
          const plan = x.key.slice(2, -2).map(k => k.split(':')[0]!);
          expect(keepsOrder(r, plan), `${t} ${f}: ${plan.join(' ')}`).toBe(true);
          for (const k of r.required) if (av.has(k)) expect(plan, `${t} ${f} ${k}`).toContain(k);
        }
      }
    }
  });
  it('the recipe names its own sections first in "add … for more", and its own headings', () => {
    const c = content({ type: 'cafe', name: 'A', tag: '', sub: '', features: 'Coffee: good', goal: 'visit', area: 'Old Town' });
    expect(missing(c).slice(0, 2)).toEqual(['services with prices', 'photos']);
    const portfolio = content({ type: 'portfolio', name: 'Mira', tag: '', sub: '', features: 'Covers: books', goal: 'lead' });
    expect(missing(portfolio).slice(0, 2)).toEqual(['photos', 'customer quotes']);
    const c2 = full('restaurant');
    const html = toHtml(page(c2, build('editorial', c2, 7)[0]!, 'editorial', 20, false, null).tree);
    expect(html).toMatch(/The table|From our guests|Book a table at Olive &amp; Ember/);
    // No type: the neutral headings, as before.
    const n = content({ name: 'X', tag: '', sub: '', features: 'A: a', goal: 'lead' });
    expect(toHtml(page(n, build('clean', n, 7)[0]!, 'clean', 20, false, null).tree)).toContain('What you get');
  });
  it('style: the user\'s pick, else the tone, else the recipe\'s first family; with Match, the options use the recipe\'s families', () => {
    expect(familyFor('swiss', 'playful', 'cafe')).toBe('swiss');
    expect(familyFor('auto', 'playful', 'cafe')).toBe('playful');
    expect(familyFor('auto', 'auto', 'clinic')).toBe('minimal');
    for (const t of Object.values(TONE_FAMILY)) expect(FAMILY_IDS).toContain(t);
    const g = generate({ ...DEFAULTS, type: 'restaurant', style: 'auto' });
    expect([g.family, g.fam]).toEqual(['elegant-dark', FAMILIES['elegant-dark'].surface]);
    // Group 7 draws each family itself: with Match, the six options come from the tone's or recipe's family first,
    // then the recipe's others, and the info line names the families used. Since 12-14 (Sebin) each set also carries
    // one wildcard from outside the recipe's three: the restaurant's first is Bold.
    expect(g.info).toContain('style: Elegant-dark, Editorial, Boutique-warm, Bold ·');
    expect(g.results[0]!.fp.family).toBe('elegant-dark');
    expect(new Set(g.results.map(r => r.fp.family))).toEqual(new Set(['elegant-dark', 'editorial', 'boutique', 'bold']));
    expect(g.results.filter(r => !RECIPES.restaurant.fams.includes(r.fp.family))).toHaveLength(1);
    const fixed = generate({ ...DEFAULTS, type: 'restaurant', style: 'retro' });
    expect(fixed.info).toContain('style: Retro ·');
    expect(fixed.results.every(r => r.fp.family === 'retro' && r.page.F.n === 'Retro')).toBe(true);
  });
});

describe('blink-8M matching (type and family only)', () => {
  it('3 to 5 anchors per type and per family, all distinct', () => {
    for (const xs of [...Object.values(TYPE_ANCHORS), ...Object.values(FAMILY_ANCHORS)]) { expect(xs.length).toBeGreaterThanOrEqual(3); expect(xs.length).toBeLessThanOrEqual(5); }
    expect(new Set(anchorTexts()).size).toBe(anchorTexts().length);
    expect(Object.keys(TYPE_ANCHORS).sort()).toEqual([...TYPE_IDS].sort());
    expect(Object.keys(FAMILY_ANCHORS).sort()).toEqual([...FAMILY_IDS].sort());
  });
  it.each([
    ['we do coffe and cakes near the beach', 'cafe'], ['dentist in jumeirah, teeth whitening', 'clinic'], ['barber fades and beards', 'salon'],
    ['app that tracks expenses for small teams, free trial', 'saas'], ['charity for street cats', 'nonprofit'], ['music festival tickets march', 'event'],
  ] as const)('%j → %s, sure', async (text, type) => {
    const m = await matchBrief(text, embed);
    expect(m.type[0]!.id).toBe(type);
    expect(m.typeSure).toBe(true);
  });
  it('a style word picks the family; with none, the family is not sure and the user picks', async () => {
    const lux = await matchBrief('wedding photographer, moody dark luxury', embed);
    expect([lux.type[0]!.id, lux.family[0]!.id, lux.familySure]).toEqual(['portfolio', 'elegant-dark', true]);
    const eco = await matchBrief('eco friendly plant shop', embed);
    expect([eco.family[0]!.id, eco.familySure]).toEqual(['organic', true]);
    const plain = await matchBrief('shawarma and grills, open late', embed);
    expect(plain.family[0]!.score).toBeLessThan(SURE);
    expect(plain.familySure).toBe(false);
  });
  it('a brief that mixes what and how is scored clause by clause, so neither half drowns the other', async () => {
    expect(clauses('family doctor and dental check-ups, moody dark luxury feel')).toEqual(['family doctor and dental check-ups, moody dark luxury feel', 'family doctor and dental check-ups', 'moody dark luxury feel']);
    expect(clauses('a, , 1, !!')).toEqual(['a, , 1, !!', 'a']);
    expect(clauses(Array.from({ length: 40 }, (_, i) => `part${i}`).join(','))).toHaveLength(13);
    const m = await matchBrief('family doctor and dental check-ups, moody dark luxury feel', embed);
    expect([m.type[0]!.id, m.typeSure, m.family[0]!.id, m.familySure]).toEqual(['clinic', true, 'elegant-dark', true]);
    const r = await matchBrief('barber fades and beards, retro vintage look', embed);
    expect([r.type[0]!.id, r.family[0]!.id, r.familySure]).toEqual(['salon', 'retro', true]);
  });
  it('below 0.35 it does not guess: nonsense and an empty brief are not sure', async () => {
    for (const t of ['asdf qwer zxcv', '', '…']) { const m = await matchBrief(t, embed); expect(m.typeSure, t).toBe(false); }
  });
  it('ranks every type and family, deterministically', async () => {
    const a = await matchBrief('kids maths tuition after school', embed), b = await matchBrief('kids maths tuition after school', embed);
    expect(a).toEqual(b);
    expect(a.type.map(x => x.id).sort()).toEqual([...TYPE_IDS].sort());
    expect(a.family.map(x => x.id).sort()).toEqual([...FAMILY_IDS].sort());
    const v = model.embed([...anchorTexts(), 'cafe']);
    expect(rank(v.at(-1)!, v.slice(0, -1)).type[0]!.id).toBe('cafe');
  });
  it('patent watch: pages are built with no embedding at all; blink is never asked to score a layout', async () => {
    const asked: string[] = [];
    const ctx = { run: async (id: string) => { asked.push(id); throw new Error('no engine in this test'); } } as never;
    const r = await uigen.pipeline(ctx, [], { ...DEFAULTS, pick: 0 });
    expect(r.files).toHaveLength(1);
    expect(asked).toEqual([]);
    // The files that build, compose and score pages (engines/sitegen since group 11 part 6A) never touch the embedder
    // or the matcher; tool.ts only declares the engine so the form's "Suggest type and style" button can load it.
    for (const f of ['gen.ts', 'recipes.ts', 'compose.ts', 'look.ts', 'landing.ts']) expect(fs.readFileSync(`engines/sitegen/${f}`, 'utf8'), f).not.toMatch(/static-embed|embed\(|\.\/match|matchBrief/);
    expect(fs.readFileSync('tools/uigen/tool.ts', 'utf8')).not.toMatch(/\.\/match|matchBrief|embed\(/);
  });
});
