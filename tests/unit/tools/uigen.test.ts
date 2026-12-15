import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';
import { motionCss } from '@/engines/sitegen/motion';
import { parseCsv } from '@/lib/csv';
import { faceCss, familiesOf, toBase64, woff2Url } from '@/engines/sitegen/fonts';
import {
  available, bentoCards, bentoClass, BENTO_BIG, build, cardWords, BUTTONS, cols, content, css, csvCell, fillCss, briefCss, cssVars, exportDoc, FAM, famFor, fromCsv, hex2lch, L, missing, mood, page, plans,
  sectionCount, slotCss, theme, tokens, toCsv, type Brief as GenBrief, type Content, type CsvContent, type FamilyId, type Goal,
} from '@/engines/sitegen/gen';
import { applyCsv, DEFAULTS, EMPTY, generate, isSample, nextSeed, Options, sampleFields, uigen } from '@/tools/uigen/tool';
import { SAMPLES, TYPE_IDS } from '@/engines/sitegen/types';
import { h, textOf, toDom, toHtml } from '@/engines/sitegen/vdom';
import { DOM_ENGINES } from '@/engines/dom';
import { BRIEFS, foreignTo, GOAL_BUTTONS, SAMPLE_TEXT, type Brief } from '../../fixtures/uigen-briefs';
import { readJson } from '../../helpers';
import { inFile, nodeCtx } from '../../helpers-tools';

type Golden = { css: { clean: string; editorial: string } };
const golden = readJson<Golden>('tests/fixtures/uigen-demo.golden.json');
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const csvOf = (s: string) => inFile('content.csv', new TextEncoder().encode(s), 'text/csv');
const FAMS = ['clean', 'editorial', 'bold'] as const;
const brief = (b: Brief, extra?: CsvContent, button = ''): GenBrief => ({ name: b.name, tag: b.tag, sub: b.sub, features: b.features.join('\n'), goal: b.goal, button, extra });
/** Proof and pricing for a test business, as an imported CSV would give them (written for the tests). */
const PROOF: CsvContent = {
  feats: [], stats: [['4.9', 'average rating'], ['12', 'years open'], ['3,000', 'clients served']],
  quotes: [['They sorted it in a day.', 'Mina A.', 'Customer'], ['Friendly and quick.', 'Jon B.', ''], ['Would use again.', 'Ana C.', 'Regular']],
  plans: [['Basic', '10 a month', 'One person', ['Item one']], ['Plus', '20 a month', 'Five people', ['Item one', 'Item two']], ['Pro', '40 a month', 'Any size', ['Item one', 'Item two', 'Item three']]],
  faqs: [['How do I start?', 'Write to us.'], ['Can I cancel?', 'Any time.']], logos: ['Alpha Co', 'Beta Ltd', 'Gamma'],
};
const FULL = content(brief(BRIEFS[0]!, PROOF));
const sampleIn = (text: string, terms: string[]) => terms.filter(t => t === t.toUpperCase() ? text.includes(t) : text.toLowerCase().includes(t.toLowerCase()));
/** Sections of a rendered page with no text and no image (an empty section). */
const emptySections = (c: Content, x: ReturnType<typeof build>[number]) => {
  const { document } = new JSDOM('<!doctype html><body></body>').window;
  const pg = toDom(page(c, x, 'clean', 250, false, null).tree, document) as HTMLElement;
  return [...pg.children].filter(el => !el.textContent!.trim() && !el.querySelector('img, .slot')).map(el => el.tagName);
};
const buttonsOf = (c: Content, x: ReturnType<typeof build>[number]) => [...toHtml(page(c, x, 'clean', 250, false, null).tree).matchAll(/<a class="b[12][^"]*">([^<]*)<\/a>/g)].map(m => m[1]!.replace(/&amp;/g, '&'));

describe('ported from the demo', () => {
  it('same style sheet as the demo (the bar-chart widths are gone with the mock)', () => {
    expect(sha(css(theme(250, 'clean', false, null), FAM.clean, 1.25))).toBe(golden.css.clean);
    expect(sha(css(theme(75, 'editorial', true, 0.12), FAM.editorial, 1.333))).toBe(golden.css.editorial);
  });
  it('39 sections, mood and style from the brief', () => {
    // 29 from the demo, plus 10 for the fuller brief (about 2, services or menu 3, photos 2, visit or contact 3).
    expect(sectionCount()).toBe(39);
    expect(mood('Ledgerly bookkeeping')).toEqual([250, 'trust']);
    expect(mood('nothing in particular')).toEqual([255, 'neutral']);
    expect(famFor('trust', 'Ledgerly')).toBe('clean');
    expect(famFor('tech', 'an api')).toBe('bold');
    expect(famFor('neutral', 'a design studio')).toBe('editorial');
  });
  it('mood and style words match whole words only (Sebin, 2026-12-13)', () => {
    expect(mood('Websites and campaigns in Dubai')).toEqual([255, 'neutral']); // "ai" inside "campaigns" and "Dubai"
    expect(mood('AI tools for teams')).toEqual([275, 'tech']);
    expect(mood('Direct billing with most insurance plans')).toEqual([250, 'trust']);
    expect(mood('Family clinics in the Marina')).toEqual([165, 'care']);
    expect(mood('painting and decorating')).toEqual([255, 'neutral']); // not "pay", "ai" or "plant"
    expect(mood('Real estate agents')).toEqual([195, 'solid']);
    expect(mood('realty')).toEqual([255, 'neutral']);
    expect(mood('Our café, open daily')).toEqual([40, 'warm']);
    expect(mood('coffee-shop')).toEqual([40, 'warm']);
    expect(famFor('neutral', 'studious habits')).toBe('clean');
    expect(famFor('neutral', 'flawless')).toBe('clean'); // not "law"
    const c = hex2lch('#2563eb');
    expect(Math.round(c.H)).toBe(263);
    expect(c.C).toBeCloseTo(0.2, 1);
  });
});

describe('pages hold only what the brief gives (Sebin, 2026-12-13)', () => {
  const cases = BRIEFS.flatMap(b => FAMS.map(f => [b.type, f, b] as const));
  it.each(cases)('%s in %s: six distinct pages, no text from the demo sample, no empty section, buttons by goal', (_, fam, b) => {
    const c = content(brief(b));
    for (const seed of [7, nextSeed(7)]) {
      const set = build(fam, c, seed);
      expect(set).toHaveLength(6);
      expect(new Set(set.map(x => x.key.join())).size).toBe(6);
      for (const x of set) {
        const text = textOf(page(c, x, fam, 250, false, null).tree);
        expect(sampleIn(text, foreignTo(b)), x.key.join(' ')).toEqual([]);
        expect(text).not.toMatch(/sample/i);
        expect(emptySections(c, x)).toEqual([]);
        const bt = buttonsOf(c, x);
        expect(bt.length).toBeGreaterThan(0);
        for (const t of bt) expect(GOAL_BUTTONS[b.goal]).toContain(t);
        // Without imported proof, pricing or questions there are no such sections.
        expect(x.key.filter(k => /^(logos|stats|quote|price|faq):/.test(k))).toEqual([]);
      }
    }
  });
  it.each(BRIEFS.map(b => [b.type, b] as const))('%s: the same with stats, quotes, plans, questions and logos imported, and the brief\'s own button', (_, b) => {
    const c = content(brief(b, PROOF, 'Join now'));
    expect(c.cta).toBe('Join now');
    expect(c.cta2).toBe(BUTTONS[b.goal][1]);
    for (const fam of FAMS) for (const x of build(fam, c, 7)) {
      const text = textOf(page(c, x, fam, 250, true, null).tree);
      expect(sampleIn(text, foreignTo(b))).toEqual([]);
      expect(emptySections(c, x)).toEqual([]);
      for (const t of buttonsOf(c, x)) expect(['Join now', BUTTONS[b.goal][1]]).toContain(t);
      expect(x.key.some(k => k.startsWith('price:'))).toBe(b.goal === 'sell');
    }
  });
  it('each business type has its own made-up sample brief, with none of the demo\'s finance copy', () => {
    expect(TYPE_IDS).toHaveLength(12);
    expect(DEFAULTS).toMatchObject({ type: 'cafe', name: SAMPLES.cafe.name });
    expect(EMPTY).toMatchObject({ name: '', tag: '', sub: '', features: '', button: '' });
    const names = new Set<string>();
    for (const t of TYPE_IDS) {
      const s = SAMPLES[t], f = sampleFields(t);
      expect(Object.keys(s)).toEqual(expect.arrayContaining(['feats', 'goal', 'name', 'sub', 'tag']));
      for (const k of Object.keys(s)) expect(['feats', 'goal', 'name', 'sub', 'tag', 'area', 'hours', 'items', 'audience', 'langs']).toContain(k);
      expect(f.type).toBe(t);
      expect(isSample({ ...f })).toBe(true);
      expect(isSample({ ...f, name: f.name + 'x' })).toBe(false);
      names.add(s.name);
      const own = [s.name, s.tag, s.sub, ...s.feats.flat()].join(' ');
      expect(SAMPLE_TEXT.filter(w => w === w.toUpperCase() ? own.includes(w) : own.toLowerCase().includes(w.toLowerCase())), t).toEqual([]);
      // A page from the sample shows the sample's own words and nothing of the demo's sample.
      const g = generate({ ...DEFAULTS, ...f });
      expect(g.results.length, t).toBe(6);
      for (const r of g.results) {
        const text = textOf(r.page.tree);
        expect(text).toContain(s.name);
        expect(SAMPLE_TEXT.filter(w => !own.toLowerCase().includes(w.toLowerCase()) && (w === w.toUpperCase() ? text.includes(w) : text.toLowerCase().includes(w.toLowerCase()))), t).toEqual([]);
      }
    }
    expect(names.size).toBe(12);
  });
  it('neutral fallbacks, never the sample: empty name, headline, description and features', () => {
    const c = content({ name: '', tag: '', sub: '', features: '', goal: 'lead' });
    expect(c).toMatchObject({ name: 'Your business', tag: 'Your business', sub: '', cta: 'Contact us', cta2: 'Book a call', feats: [], stats: [], quotes: [], plans: [], faqs: [], logos: [], img: null });
    const d = content({ name: 'x'.repeat(500), tag: 'Hi', sub: '', features: 'only one line', goal: 'sell' });
    expect(d.name).toHaveLength(60);
    expect(d.feats).toEqual([['only one line', '']]);
    // The brief's button replaces the first; the second goes when it says the same.
    expect(content({ name: 'A', tag: '', sub: '', features: '', goal: 'sell', button: 'sign up' })).toMatchObject({ cta: 'sign up', cta2: '' });
    // Imported rows with nothing in them are left out.
    const e = content({ name: 'A', tag: '', sub: '', features: '', goal: 'sell', extra: { feats: [], stats: [['', 'x']], quotes: [[' ', 'n', 'r']], plans: [], faqs: [['', 'a']], logos: [' '] } });
    expect([e.stats, e.quotes, e.faqs, e.logos]).toEqual([[], [], [], []]);
  });
  it('fewer than six only when the content allows no more, and the reason names what to add', () => {
    const none = content({ name: 'A', tag: '', sub: '', features: '', goal: 'sell' });
    expect(build('clean', none, 7).map(x => x.key.join(' '))).toEqual(expect.arrayContaining(['nav:bar hero:split cta:band foot:cols']));
    expect(build('clean', none, 7)).toHaveLength(4);
    expect(build('editorial', none, 7)).toHaveLength(6);
    expect(build('bold', none, 7)).toHaveLength(6);
    expect(missing(none)).toEqual(['features', 'customer quotes', 'stats', 'questions', 'customer logos', 'plans', 'services with prices', 'photos', 'an audience']);
    // The form always has a business type (café here), so its recipe's sections are named first (group 3).
    // Group 7: 'clean' is read as Minimal, and a brief with no mood words takes its business type's hue (café 45), not
    // the old blue-violet 255 for everyone.
    expect(generate({ ...EMPTY, goal: 'sell', style: 'clean' }).info).toBe('Colour for the business type (hue 45) · style: Minimal · 4 distinct picks. Only 4 different pages fit this brief; add services with prices, opening hours, an address or a phone number, photos, features, customer quotes, stats, questions, customer logos, plans or an audience for more.');
    // One feature is enough for six in every style.
    const one = content({ name: 'A', tag: '', sub: '', features: 'Only: one', goal: 'lead' });
    for (const f of FAMS) expect(build(f, one, 7)).toHaveLength(6);
    // The demo's sections are all filled in FULL; the fuller brief's three are named until they are given too.
    expect(missing(FULL)).toEqual(['services with prices', 'photos', 'an audience']);
    const px = { src: 'data:image/png;base64,iVBORw0KGgo=', w: 800, h: 600, alt: '' };
    const all = content({ ...brief(BRIEFS[0]!, PROOF), items: 'Setup | 99', audience: 'Small teams', photos: [px, px, px] });
    expect(missing(all)).toEqual([]);
  });
  it('the grammar uses only sections with content; pricing needs plans and sign-ups, after the quote when there is one', () => {
    expect(plans(new Set())).toEqual([[]]);
    expect(plans(new Set(['feat']))).toEqual([['feat']]);
    expect(plans(available(FULL))).toHaveLength(16);
    expect(available(FULL)).toEqual(new Set(['logos', 'stats', 'feat', 'quote', 'price', 'faq']));
    expect(available({ ...FULL, quotes: [] }).has('price')).toBe(true);
    expect(available({ ...FULL, goal: 'lead' }).has('price')).toBe(false);
    for (const m of plans(available(FULL))) expect(m.indexOf('quote')).toBeLessThan(m.indexOf('price'));
    const noq = { ...FULL, quotes: [] };
    for (const m of plans(available(noq))) { expect(m).toContain('price'); expect(m).not.toContain('quote'); }
    const cs = build('clean', noq, 7);
    expect(cs.length).toBeGreaterThan(0);
    for (const x of cs) expect(x.key.some(k => k.startsWith('price:'))).toBe(true);
  });
  it('the image slot: the user\'s own picture, or a plain box of the intended size', () => {
    const slot = toHtml(L.hero.split!.h(FULL, { kinds: [], h1: null, h2: null }));
    expect(slot).toContain('<div class="slot r43"><b>Add your image</b><span>1200 × 900 px</span></div>');
    const src = 'data:image/png;base64,iVBORw0KGgo=';
    const own = toHtml(L.hero.center!.h({ ...FULL, img: { src, w: 640, h: 480, alt: '' } }, { kinds: [], h1: null, h2: null }));
    expect(own).toContain(`<img class="im" src="${src}" alt="Shiftboard" width="640" height="480">`);
    expect(own).not.toContain('slot');
    expect(slotCss()).toContain('.pg .slot{');
    // Nothing of the bar-chart mock is left in any section.
    for (const k of Object.values(L)) for (const v of Object.values(k)) expect(toHtml(v.h(FULL, { kinds: ['feat', 'quote', 'price', 'faq'], h1: null, h2: null }))).not.toMatch(/class="(mk|ml|mh)/);
  });
  it('nav and footer link only to the sections the page has', () => {
    const c = content(brief(BRIEFS[1]!));
    const x = build('clean', c, 7)[0]!;
    const html = toHtml(page(c, x, 'clean', 250, false, null).tree);
    // Nav links use the section's own name, never "Features" (Sebin, 12-14).
    expect(html).toContain('<span class="nl"><a href="#features">What you get</a></span>');
    expect(html).not.toContain('>Features<');
    expect(html).not.toMatch(/>(Pricing|Reviews|Questions|Product|Customers|Log in)<\/a>/);
    // Every link to a section lands on a section of this page.
    for (const [, id] of html.matchAll(/href="#([a-z-]+)"/g)) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('<small>© Marina Family Clinic</small>');
  });
});

describe('layout rules', () => {
  const contents = [FULL, content(brief(BRIEFS[1]!, PROOF)), ...BRIEFS.map(b => content(brief(b)))];
  const all = FAMS.flatMap(f => contents.flatMap(c => [1, 7, 99, 424242].map(s => [f, c, build(f, c, s)] as const)));
  it('six distinct pages, each nav and hero first, call to action and footer last', () => {
    for (const [, , cands] of all) {
      expect(cands).toHaveLength(6);
      expect(new Set(cands.map(c => c.key.join())).size).toBe(6);
      for (const c of cands) {
        expect(c.key[0]).toMatch(/^nav:/); expect(c.key[1]).toMatch(/^hero:/);
        expect(c.key.at(-2)).toMatch(/^cta:/); expect(c.key.at(-1)).toMatch(/^foot:/);
      }
    }
  });
  it('no two coloured bands touch, one feature section, a quote comes before pricing, pricing shows with plans with or without a quote, leads have no pricing', () => {
    for (const [, content, cands] of all) for (const c of cands) {
      c.secs.forEach((s, i) => { if (i) { const a = c.secs[i - 1]![2], b = s[2]; expect(!!(a.dark || a.acc) && !!(b.dark || b.acc)).toBe(false); } });
      expect(c.key.filter(k => k.startsWith('feat:'))).toHaveLength(content.feats.length ? 1 : 0);
      const q = c.key.findIndex(k => k.startsWith('quote:')), p = c.key.findIndex(k => k.startsWith('price:'));
      expect(q > 0).toBe(content.quotes.length > 0);
      if (content.goal === 'lead') expect(p).toBe(-1); else expect(p > 0).toBe(content.plans.length > 0);
      if (p >= 0 && q >= 0) expect(q).toBeLessThan(p);
    }
  });
  it('only sections of the chosen style are used, and only where their content exists', () => {
    for (const [fam, content, cands] of all) for (const c of cands) for (const [kind, v] of c.secs) {
      expect(L[kind][v]!.f).toContain(fam[0]);
      if (L[kind][v]!.need) expect(L[kind][v]!.need!(content)).toBe(true);
    }
  });
  it('the same brief and seed give the same pages; More options gives others', () => {
    expect(build('clean', FULL, 7).map(c => c.key)).toEqual(build('clean', FULL, 7).map(c => c.key));
    expect(build('clean', FULL, nextSeed(7)).map(c => c.key)).not.toEqual(build('clean', FULL, 7).map(c => c.key));
    expect(nextSeed(7)).toBe(337897);
  });
});

describe('content is text, never markup', () => {
  const evil = '<script>alert(1)</script> "x" & <img src=x onerror=alert(1)>';
  const c = content({ name: evil, tag: evil, sub: evil, features: `${evil}: ${evil}\nTwo: b\nThree: c`, goal: 'sell', button: evil.slice(0, 40), extra: PROOF });
  const p = page(c, build('bold', c, 7)[0]!, 'bold', 20, false, null);
  const doc = exportDoc(c, p);
  it('escapes every field in the exported file', () => {
    const parsed = new JSDOM(doc).window.document;
    expect(parsed.querySelectorAll('script,img,iframe,object,embed,link,base')).toHaveLength(0);
    expect([...parsed.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.name)).filter(a => a.startsWith('on'))).toEqual([]);
    expect(parsed.title).toBe(evil);
    expect(doc).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(doc).toMatch(/<title>&lt;script&gt;/);
    expect(doc).toMatch(/content="&lt;script&gt;alert\(1\)&lt;\/script&gt; &quot;x&quot; &amp;/);
  });
  it('the page markup has no style attribute, no script and only allowed attributes', () => {
    const body = new JSDOM(toHtml(p.tree)).window.document.body;
    expect(body.querySelectorAll('script,style,img,[style]')).toHaveLength(0);
    // class, plus id on sections and href on links to them (the fuller brief adds in-page links). No other address.
    expect(new Set([...body.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.name)))).toEqual(new Set(['class', 'href', 'id']));
    const hrefs = [...body.querySelectorAll('[href]')].map(e => e.getAttribute('href')!);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const u of hrefs) { expect(u).toMatch(/^#[a-z]/); expect(body.querySelector(u)).not.toBeNull(); }
    expect([...body.querySelectorAll('[href]')].every(e => e.tagName === 'A')).toBe(true);
  });
  it('refuses tags and attributes outside the allow-list, and any image but an inline PNG, JPEG, WebP or GIF', () => {
    expect(() => toHtml(h('div', { onclick: 'x' }))).toThrow('Attribute not allowed');
    for (const src of ['https://x.test/a.png', '//x.test/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PGI+', 'javascript:alert(1)', 'data:image/png;base64,AA"onerror=x'])
      expect(() => toHtml(h('img', { src }))).toThrow('Image source not allowed');
    expect(() => toHtml(h('div', { src: 'data:image/png;base64,AA==' }))).toThrow('Image source not allowed');
    expect(() => toHtml(h('img', { src: 'data:image/png;base64,AA==', width: '1;x' }))).toThrow('Bad size');
    expect(toHtml(h('img', { src: 'data:image/png;base64,AA==', alt: '"x"', width: 2, height: 2 }))).toBe('<img src="data:image/png;base64,AA==" alt="&quot;x&quot;" width="2" height="2">');
    expect(() => toHtml(h('div', { style: 'color:red' }))).toThrow('Attribute not allowed');
    expect(() => toHtml(h('scr ipt', null))).toThrow('Bad tag');
  });
  it('builds the preview with DOM calls only: the same text, no element from the content', () => {
    const { document } = new JSDOM('<!doctype html><body></body>').window;
    const n = toDom(p.tree, document) as HTMLElement;
    document.body.append(n);
    expect(n.querySelectorAll('script,img,style,[onerror],[style]')).toHaveLength(0);
    expect(n.textContent).toBe(textOf(p.tree));
    expect(n.textContent).toContain('<script>alert(1)</script>');
    expect(n.outerHTML).toBe(toHtml(p.tree));
  });
});

describe('design exports', () => {
  const p = page(FULL, build('clean', FULL, 7)[0]!, 'clean', 250, false, null);
  it('tokens and CSS variables', () => {
    const t = tokens(p);
    expect(t).toMatchObject({ name: 'Localkit page theme', mode: 'light', style: 'Clean', type: { ratio: 1.25, sizesPx: [16, 20, 25, 31.3, 39.1] }, radius: { basePx: 14 } });
    expect(t.color.acc).toBe('oklch(52% 0.16 250)');
    expect(cssVars(p)).toContain('  --color-acc: oklch(52% 0.16 250);\n');
    expect(cssVars(p)).toContain("  --font-heading: 'DM Sans',system-ui,sans-serif;");
  });
  it('the export holds the fonts given to it and nothing from elsewhere', () => {
    const doc = exportDoc(FULL, p, "@font-face{font-family:'DM Sans';src:url(data:font/woff2;base64,AAAA) format('woff2')}");
    expect(doc).toMatch(/<style>body\{margin:0\}@font-face\{font-family:'DM Sans'/);
    expect(doc).not.toMatch(/https?:\/\/|\/\/[a-z]/i);
  });
});

describe('content CSV', () => {
  it('round-trips every field, the brief\'s button text included', () => {
    const c = { ...FULL, button: 'Join now' };
    const back = fromCsv(parseCsv(toCsv(c)));
    expect(back).toEqual({ name: c.name, tag: c.tag, sub: c.sub, button: 'Join now', feats: c.feats, stats: c.stats, quotes: c.quotes, plans: c.plans, faqs: c.faqs, logos: c.logos,
      brief: { type: '', area: '', audience: '', tone: '', languages: '', phone: '', email: '', address: '' } });
    // Without its own button text the CSV keeps the cell empty, so a later change of goal still changes the button.
    expect(toCsv(FULL)).toContain('cta,button,\n');
  });
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])('guards the formula cell %j and reads it back unchanged', v => {
    expect(csvCell(v).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
    const back = fromCsv(parseCsv(toCsv({ ...FULL, name: v })));
    expect(back.name).toBe(v);
  });
  it('ignores unknown rows and numbers past 50', () => {
    const x = fromCsv(parseCsv('section,field,text\nlogo 51,name,Far\nlogo 2,name,B\nnonsense,x,y\nlogo 0,name,Zero\n'));
    expect(x.logos).toEqual(['B']);
  });
});

describe('tool', () => {
  it('has a strict manifest, the html-to-image engine, and blink-8M only for matching a description', () => {
    expect(uigen.engines).toEqual(['html-to-image', 'static-embed']);
    expect(Object.keys(DOM_ENGINES)).toContain('html-to-image');
    expect(() => Options.parse({ ...DEFAULTS, extra: 1 })).toThrow();
    expect(() => Options.parse({ ...DEFAULTS, colour: 'red' })).toThrow();
    expect(() => Options.parse({ ...DEFAULTS, pick: 6 })).toThrow();
  });
  it('generates six pages, all in the brand hue (from the brief or a brand colour)', () => {
    const g = generate(DEFAULTS);
    // The café recipe's families, Boutique-warm first (group 3), each drawn with its own accent lightness and chroma
    // (group 7), plus one wildcard (Bold). Since 12-14 (Sebin) there are no per-option hue shifts: every option and
    // every CTA uses the brand hue.
    expect(g.info).toBe('Matched mood: warm (hue 40) · style: Boutique-warm, Organic, Playful, Bold · 6 distinct picks');
    expect([g.family, g.fam]).toEqual(['boutique', 'editorial']);
    expect(g.results.map(r => r.page.t.acc.split(' ').at(-1)!.replace(')', ''))).toEqual(['40', '40', '40', '40', '40', '40']);
    const own = generate({ ...DEFAULTS, colour: '#2563eb' });
    expect(own.info).toMatch(/^Your colour \(hue 263\)/);
    expect(new Set(own.results.map(r => r.page.t.acc)).size).toBe(1);
  });
  it('saves the chosen page as one HTML file', async () => {
    const r = await uigen.pipeline(nodeCtx, [], { ...DEFAULTS, pick: 2 });
    expect(r.files).toHaveLength(1);
    expect(r.files[0]!.name).toBe('corner-bean-page.html');
    const html = new TextDecoder().decode(r.files[0]!.bytes);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('Coffee, fresh bakes and a quiet table');
    expect(r.message).toBe('6 pages made. Saved option 3.');
  });
  it('takes a content CSV: its name, headline, features and proof replace the brief', async () => {
    const csv = '﻿section,field,text\nbrand,name,Tidewell\nhero,headline,Clean hulls every week\nhero,description,Divers clean every boat in the marina.\nfeature 1,title,A\nfeature 1,description,a\nfeature 2,title,B\nfeature 3,title,C\nlogo 1,name,Harbor Co\ncta,button,Book a survey\n';
    const { opts, extra } = applyCsv(DEFAULTS, csv);
    expect(opts.name).toBe('Tidewell');
    expect(opts.features).toBe('A: a\nB: \nC: ');
    const g = generate(opts, extra);
    expect(g.content.logos).toEqual(['Harbor Co']);
    expect(opts.button).toBe('Book a survey');
    expect(g.content.cta).toBe('Book a survey');
    expect(g.info).toMatch(/^Matched mood: open \(hue 215\)/);
    const r = await uigen.pipeline(nodeCtx, [csvOf(csv)], DEFAULTS);
    expect(r.files[0]!.name).toBe('tidewell-page.html');
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toContain('Harbor Co');
  });
  it('keeps an imported feature title that has a colon in it, until the features box is edited', () => {
    const csv = 'section,field,text\nfeature 1,title,Step 1: Book\nfeature 1,description,Pick a time: any day\nfeature 2,title,"=HYPERLINK(""http://x.test"")"\nfeature 3,title,C\nfeature 3,description,c\n';
    const { opts, extra } = applyCsv(DEFAULTS, csv);
    expect(generate(opts, extra).content.feats).toEqual([['Step 1: Book', 'Pick a time: any day'], ['=HYPERLINK("http://x.test")', ''], ['C', 'c']]);
    // Once the box is edited, its lines are the features again.
    expect(generate({ ...opts, features: 'A: a\nB: b\nC: c' }, extra).content.feats).toEqual([['A', 'a'], ['B', 'b'], ['C', 'c']]);
  });
  it('never leaves a large bento card with one short line (group 11): the first card with enough words takes the large slot, else it is an ordinary tile', () => {
    const short = (t: string): [string, string] => [t, 'One short line.'];
    const long = (t: string): [string, string] => [t, 'A longer description that runs well past fifteen words so the large card has enough text to fill it.'];
    expect(cardWords(short('Coffee'))).toBeLessThan(BENTO_BIG);
    expect(cardWords(long('Coffee'))).toBeGreaterThanOrEqual(BENTO_BIG);
    // The first card is long enough: order kept, large.
    expect(bentoCards([long('A'), short('B'), short('C')])).toEqual([[long('A'), short('B'), short('C')], true]);
    // A later card is long enough: it moves to the front, the rest keep their order.
    expect(bentoCards([short('A'), short('B'), long('C'), short('D')])).toEqual([[long('C'), short('A'), short('B'), short('D')], true]);
    // None is: the order is kept and the first card is an ordinary tile.
    expect(bentoCards([short('A'), short('B'), short('C')])).toEqual([[short('A'), short('B'), short('C')], false]);
    const bento = (feats: [string, string][]) => toHtml(L.feat.bento!.h({ ...FULL, feats }, { kinds: [], h1: null, h2: null }));
    expect(bento([short('A'), short('B'), short('C')])).toContain('class="cd n0 tile"');
    const html = bento([short('A'), short('B'), long('C')]);
    expect(html).not.toContain(' tile"');
    expect(html.indexOf('<h3>C</h3>')).toBeLessThan(html.indexOf('<h3>A</h3>'));
    // The small first tile takes one cell; the large title size is for the large card only.
    expect(fillCss()).toContain('.pg .bn .n0.tile{grid-column:auto;grid-row:auto}.pg .bn:has(.n0.tile){grid-auto-rows:auto}');
    expect(slotCss()).toContain('.pg .bn .n0:not(.tile) h3{');
  });
  it("keeps a text-only feature row's title next to its line at phone width (group 11)", () => {
    expect(fillCss()).toMatch(/@container \(max-width:760px\)\{[^@]*\.pg \.zr\.tx\{gap:8px\}/);
  });
  it('fills every row of a grid: features in 3, 2, or two over three; the bento with four; an odd number of questions', () => {
    expect([3, 4, 5, 6].map(cols)).toEqual([3, 2, 5, 3]);
    expect([0, 1, 2, 3].map(i => bentoClass(i, 4))).toEqual(['cd n0', 'cd n1', 'cd n2', 'cd n3 last']);
    expect(bentoClass(3, 5)).toBe('cd n3');
    const grid = (c: Content, kind: 'feat' | 'faq') => {
      const html = toHtml(L[kind].grid!.h(c, { kinds: [], h1: null, h2: null }));
      return html.match(/class="g (c\d)"/)![1];
    };
    const five = { ...FULL, feats: FULL.feats.slice(0, 5) };
    expect(grid(five, 'feat')).toBe('c5');
    expect(grid({ ...FULL, faqs: [...FULL.faqs, ['Third?', 'Yes.']] }, 'faq')).toBe('c1');
    expect(grid(FULL, 'faq')).toBe('c2');
    expect(toHtml(L.feat.bento!.h({ ...FULL, feats: FULL.feats.slice(0, 4) }, { kinds: [], h1: null, h2: null }))).toContain('class="cd n3 last"');
    const css = page(FULL, build('bold', FULL, 7)[0]!, 'bold', 250, false, null).css;
    expect(css.endsWith(fillCss() + slotCss() + briefCss() + motionCss('clean'))).toBe(true);
    expect(fillCss()).toContain('.pg .c5{grid-template-columns:repeat(6,minmax(0,1fr))}');
    expect(fillCss()).toContain('.pg .bn .n3.last{grid-column:span 3}');
  });
  it('refuses other files and more than one file', async () => {
    await expect(uigen.pipeline(nodeCtx, [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], DEFAULTS)).rejects.toThrow('not a supported file');
    await expect(uigen.pipeline(nodeCtx, [csvOf('a'), csvOf('b')], DEFAULTS)).rejects.toThrow('At most 1 files');
  });
});

describe('embedded fonts', () => {
  it('lists only the fonts the site hosts', () => {
    expect(familiesOf(FAM.editorial.hd, FAM.editorial.bd)).toEqual(['DM Serif Display', 'DM Sans']);
    expect(familiesOf(FAM.bold.hd, FAM.bold.bd)).toEqual(['Space Grotesk', 'DM Sans']);
  });
  it('finds the woff2 file and writes a clean @font-face', () => {
    expect(woff2Url('url("/_next/static/media/a.woff2") format("woff2"), url(/x.woff) format("woff")')).toBe('/_next/static/media/a.woff2');
    expect(woff2Url('url(/x.woff)')).toBeNull();
    const css = faceCss({ family: "DM Sans'}body{x", style: 'normal', weight: '400', range: 'U+0000-00FF, U+0131' }, 'QUJD');
    expect(css).toBe("@font-face{font-family:'DM Sansbodyx';font-style:normal;font-weight:400;font-display:swap;unicode-range:U+0000-00FF, U+0131;src:url(data:font/woff2;base64,QUJD) format('woff2')}");
    expect(toBase64(new TextEncoder().encode('ABC'))).toBe('QUJD');
  });
});
