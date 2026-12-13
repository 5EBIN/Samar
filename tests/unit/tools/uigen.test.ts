import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';
import { parseCsv } from '@/lib/csv';
import { faceCss, familiesOf, toBase64, woff2Url } from '@/tools/uigen/fonts';
import {
  barCss, bentoClass, build, cols, content, css, csvCell, fillCss, cssVars, exportDoc, FAM, famFor, fromCsv, hex2lch, L, mood, page, plans, SAMPLE, sectionCount, theme, tokens, toCsv,
  type Content, type FamilyId, type Goal,
} from '@/tools/uigen/gen';
import { applyCsv, DEFAULTS, generate, nextSeed, Options, uigen } from '@/tools/uigen/tool';
import { h, textOf, toDom, toHtml } from '@/tools/uigen/vdom';
import { DOM_ENGINES } from '@/engines/dom';
import { readJson } from '../../helpers';
import { inFile, nodeCtx } from '../../helpers-tools';

type Golden = { cases: { fam: FamilyId; goal: Goal; seed: number; pages: { key: string; e: number; html: [string, string] }[] }[]; css: { clean: string; editorial: string } };
const golden = readJson<Golden>('tests/fixtures/uigen-demo.golden.json');
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const csvOf = (s: string) => inFile('content.csv', new TextEncoder().encode(s), 'text/csv');

describe('same pages as the demo', () => {
  // The fixture was made by running the demo's UG code on the sample brief (see DECISIONS, 2026-12-11).
  it.each(golden.cases.map(c => [c.fam, c.goal, c.seed, c] as const))('%s, %s, seed %i: same six pages, scores and markup', (fam, goal, seed, c) => {
    const got = build(fam, goal, seed);
    // Where the demo showed the same page twice, the port keeps the pages before the repeat and fills the set
    // with the next most distinct page (DECISIONS, 2026-12-11).
    const keys = c.pages.map(p => p.key), d = keys.findIndex((k, i) => keys.indexOf(k) < i), n = d < 0 ? 6 : d;
    expect(got.map(x => x.key.join(' ')).slice(0, n)).toEqual(keys.slice(0, n));
    expect(new Set(got.map(x => x.key.join())).size).toBe(got.length);
    got.slice(0, n).forEach((x, i) => {
      expect(x.e).toBeCloseTo(c.pages[i]!.e, 5);
      for (const [j, dark] of [false, true].entries()) expect(sha(toHtml(page(SAMPLE, x, fam, 250, dark, null).tree))).toBe(c.pages[i]!.html[j]);
    });
  });
  it('same style sheet as the demo, plus the bar width classes', () => {
    const strip = (s: string) => s.replace(barCss() + '\n', '');
    expect(sha(strip(css(theme(250, 'clean', false, null), FAM.clean, 1.25)))).toBe(golden.css.clean);
    expect(sha(strip(css(theme(75, 'editorial', true, 0.12), FAM.editorial, 1.333)))).toBe(golden.css.editorial);
    expect(barCss()).toBe('.pg .ml .w78{width:78%}.pg .ml .w62{width:62%}.pg .ml .w90{width:90%}.pg .ml .w55{width:55%}.pg .ml .w70{width:70%}');
  });
  it('29 sections, 30 page plans for sign-ups, mood and style from the brief', () => {
    expect(sectionCount()).toBe(29);
    expect(plans('sell')).toHaveLength(30);
    expect(mood('Ledgerly bookkeeping')).toEqual([250, 'trust']);
    expect(mood('nothing in particular')).toEqual([255, 'neutral']);
    expect(famFor('trust', 'Ledgerly')).toBe('clean');
    expect(famFor('tech', 'an api')).toBe('bold');
    expect(famFor('neutral', 'a design studio')).toBe('editorial');
    const c = hex2lch('#2563eb');
    expect(Math.round(c.H)).toBe(263);
    expect(c.C).toBeCloseTo(0.2, 1);
  });
});

describe('layout rules', () => {
  const all = (['clean', 'editorial', 'bold'] as const).flatMap(f => (['sell', 'lead'] as const).flatMap(g => [1, 7, 99, 424242].map(s => [f, g, build(f, g, s)] as const)));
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
  it('no two coloured bands touch, two feature sections differ, proof comes before pricing, leads have no pricing', () => {
    for (const [, goal, cands] of all) for (const c of cands) {
      c.secs.forEach((s, i) => { if (i) { const a = c.secs[i - 1]![2], b = s[2]; expect(!!(a.dark || a.acc) && !!(b.dark || b.acc)).toBe(false); } });
      const feats = c.key.filter(k => k.startsWith('feat:'));
      expect(new Set(feats).size).toBe(feats.length);
      const q = c.key.findIndex(k => k.startsWith('quote:')), p = c.key.findIndex(k => k.startsWith('price:'));
      expect(q).toBeGreaterThan(0);
      if (goal === 'lead') expect(p).toBe(-1); else expect(q).toBeLessThan(p);
    }
  });
  it('only sections of the chosen style are used', () => {
    for (const [fam, , cands] of all) for (const c of cands) for (const [kind, v] of c.secs) expect(L[kind][v]!.f).toContain(fam[0]);
  });
  it('the same brief and seed give the same pages; More options gives others', () => {
    expect(build('clean', 'sell', 7).map(c => c.key)).toEqual(build('clean', 'sell', 7).map(c => c.key));
    expect(build('clean', 'sell', nextSeed(7)).map(c => c.key)).not.toEqual(build('clean', 'sell', 7).map(c => c.key));
    expect(nextSeed(7)).toBe(337897);
  });
});

describe('content is text, never markup', () => {
  const evil = '<script>alert(1)</script> "x" & <img src=x onerror=alert(1)>';
  const c = content({ name: evil, tag: evil, sub: evil, features: `${evil}: ${evil}\nTwo: b\nThree: c` });
  const p = page(c, build('bold', 'sell', 7)[0]!, 'bold', 20, false, null);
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
    expect(new Set([...body.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.name)))).toEqual(new Set(['class']));
  });
  it('refuses tags and attributes outside the allow-list', () => {
    expect(() => toHtml(h('div', { onclick: 'x' }))).toThrow('Attribute not allowed');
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
  it('limits field lengths and falls back to the sample', () => {
    const d = content({ name: 'x'.repeat(500), tag: '', sub: '', features: 'only one line' });
    expect(d.name).toHaveLength(60);
    expect(d.tag).toBe(SAMPLE.tag);
    expect(d.feats).toBe(SAMPLE.feats);
  });
});

describe('design exports', () => {
  const p = page(SAMPLE, build('clean', 'sell', 7)[0]!, 'clean', 250, false, null);
  it('tokens and CSS variables', () => {
    const t = tokens(p);
    expect(t).toMatchObject({ name: 'Localkit page theme', mode: 'light', style: 'Clean', type: { ratio: 1.25, sizesPx: [16, 20, 25, 31.3, 39.1] }, radius: { basePx: 14 } });
    expect(t.color.acc).toBe('oklch(52% 0.16 250)');
    expect(cssVars(p)).toContain('  --color-acc: oklch(52% 0.16 250);\n');
    expect(cssVars(p)).toContain("  --font-heading: 'DM Sans',system-ui,sans-serif;");
  });
  it('the export holds the fonts given to it and nothing from elsewhere', () => {
    const doc = exportDoc(SAMPLE, p, "@font-face{font-family:'DM Sans';src:url(data:font/woff2;base64,AAAA) format('woff2')}");
    expect(doc).toMatch(/<style>body\{margin:0\}@font-face\{font-family:'DM Sans'/);
    expect(doc).not.toMatch(/https?:\/\/|\/\/[a-z]/i);
  });
});

describe('content CSV', () => {
  it('round-trips the sample', () => {
    const back = fromCsv(parseCsv(toCsv(SAMPLE)));
    expect(back).toEqual({ name: SAMPLE.name, tag: SAMPLE.tag, sub: SAMPLE.sub, cta: SAMPLE.cta, feats: SAMPLE.feats, stats: SAMPLE.stats, quotes: SAMPLE.quotes, plans: SAMPLE.plans, faqs: SAMPLE.faqs, logos: SAMPLE.logos });
  });
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])('guards the formula cell %j and reads it back unchanged', v => {
    expect(csvCell(v).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
    const back = fromCsv(parseCsv(toCsv({ ...SAMPLE, name: v })));
    expect(back.name).toBe(v);
  });
  it('ignores unknown rows and numbers past 50', () => {
    const x = fromCsv(parseCsv('section,field,text\nlogo 51,name,Far\nlogo 2,name,B\nnonsense,x,y\nlogo 0,name,Zero\n'));
    expect(x.logos).toEqual(['B']);
  });
});

describe('tool', () => {
  it('has a strict manifest and the html-to-image engine', () => {
    expect(uigen.engines).toEqual(['html-to-image']);
    expect(Object.keys(DOM_ENGINES)).toContain('html-to-image');
    expect(() => Options.parse({ ...DEFAULTS, extra: 1 })).toThrow();
    expect(() => Options.parse({ ...DEFAULTS, colour: 'red' })).toThrow();
    expect(() => Options.parse({ ...DEFAULTS, pick: 6 })).toThrow();
  });
  it('generates six pages, with hue shifts from the brief or one hue from a brand colour', () => {
    const g = generate(DEFAULTS);
    expect(g.info).toBe('Matched mood: trust (hue 250) · style: Clean · 6 distinct picks');
    expect(g.results.map(r => r.page.t.acc)).toEqual([250, 250, 262, 238, 274, 226].map(x => `oklch(52% 0.16 ${x})`));
    const own = generate({ ...DEFAULTS, colour: '#2563eb' });
    expect(own.info).toMatch(/^Your colour \(hue 263\)/);
    expect(new Set(own.results.map(r => r.page.t.acc)).size).toBe(1);
  });
  it('saves the chosen page as one HTML file', async () => {
    const r = await uigen.pipeline(nodeCtx, [], { ...DEFAULTS, pick: 2 });
    expect(r.files).toHaveLength(1);
    expect(r.files[0]!.name).toBe('ledgerly-page.html');
    const html = new TextDecoder().decode(r.files[0]!.bytes);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('Bookkeeping that closes itself');
    expect(r.message).toBe('6 pages made. Saved option 3.');
  });
  it('takes a content CSV: its name, headline, features and proof replace the brief', async () => {
    const csv = '﻿section,field,text\nbrand,name,Tidewell\nhero,headline,Clean hulls every week\nhero,description,Divers clean every boat in the marina.\nfeature 1,title,A\nfeature 1,description,a\nfeature 2,title,B\nfeature 3,title,C\nlogo 1,name,Harbor Co\ncta,button,Book a survey\n';
    const { opts, extra } = applyCsv(DEFAULTS, csv);
    expect(opts.name).toBe('Tidewell');
    expect(opts.features).toBe('A: a\nB: \nC: ');
    const g = generate(opts, extra);
    expect(g.content.logos).toEqual(['Harbor Co']);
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
  it('fills every row of a grid: features in 3, 2, or two over three; the bento with four; an odd number of questions', () => {
    expect([3, 4, 5, 6].map(cols)).toEqual([3, 2, 5, 3]);
    expect([0, 1, 2, 3].map(i => bentoClass(i, 4))).toEqual(['cd n0', 'cd n1', 'cd n2', 'cd n3 last']);
    expect(bentoClass(3, 5)).toBe('cd n3');
    const grid = (c: Content, kind: 'feat' | 'faq') => {
      const html = toHtml(L[kind].grid!.h(c));
      return html.match(/class="g (c\d)"/)![1];
    };
    const five = { ...SAMPLE, feats: SAMPLE.feats.slice(0, 5) };
    expect(grid(five, 'feat')).toBe('c5');
    expect(grid({ ...SAMPLE, faqs: SAMPLE.faqs.slice(0, 3) }, 'faq')).toBe('c1');
    expect(grid(SAMPLE, 'faq')).toBe('c2');
    expect(toHtml(L.feat.bento!.h({ ...SAMPLE, feats: SAMPLE.feats.slice(0, 4) }))).toContain('class="cd n3 last"');
    const css = page(SAMPLE, build('bold', 'sell', 7)[0]!, 'bold', 250, false, null).css;
    expect(css.endsWith(fillCss())).toBe(true);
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
