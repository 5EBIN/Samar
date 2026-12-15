import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { exportDoc, type CsvContent } from '../../engines/sitegen/gen';
import { DEFAULTS, generate, nextSeed, sampleFields, seenWith, type Options } from '../../tools/uigen/tool';
import { fieldSecs } from '../../engines/sitegen/recipes';
import { TYPE_IDS, type TypeId } from '../../engines/sitegen/types';
import { CAFE, CLINIC } from '../fixtures/uigen-full-briefs';
import { contrastFaults, geometryFaults, paletteFaults } from './helpers/page-checks';

// Layout checker (Sebin, 2026-12-14, part 1): pure DOM geometry on exported generator pages, test code only.
// At 360, 390, 720, 1024 and 1280 px, with animations off so every element is in its final state:
//   overflow (scrollWidth > clientWidth; scrollHeight > clientHeight where overflow is hidden), sibling overlap
//   (absolutely placed and decorative layers excepted), text outside the viewport, AA contrast on every text node,
//   the palette rule (brand hue family, neutrals, one harmony colour; CTAs in the brand colour) and the recipe
//   rule on minimum content per section; since group 10 (12-14) also no empty decorative box, no drop cap on text under
//   three lines and no number alone in a row of numbers.
// Pages: every contact-sheet option (clinic and café, 12 each) and LAYOUT_SEEDS random seeds per business type.
const WIDTHS = [360, 390, 720, 1024, 1280];
const SEEDS = Number(process.env.LAYOUT_SEEDS || 200);
const TOL = 20, NEUTRAL = 0.035, MIN_WORDS = 25;

type Doc = { label: string; doc: string; type: TypeId };

const EXTRA: CsvContent = { feats: [], stats: [['4.9', 'average rating'], ['12', 'years open'], ['3k', 'regulars']],
  quotes: [['Friendly, quick and exactly what we needed.', 'Sam P.', 'Customer'], ['We keep coming back.', 'Noor A.', '']],
  plans: [['Basic', 'AED 99', 'The essentials', []], ['Plus', 'AED 199', 'Everything in Basic and more', []]],
  faqs: [['Do I need to book?', 'Booking helps, walk-ins are welcome.'], ['Is there parking?', 'Yes, behind the building.']], logos: [] };
const COLOURS = ['#e11d48', '#2563eb', '#16a34a', '#facc15', '#7c3aed', '#0f766e'];

/** A small deterministic generator, so a failing seed can be replayed by its number. */
const rng = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const sheetDocs = (): Doc[] => {
  const out: Doc[] = [];
  for (const [name, b] of [['clinic', CLINIC], ['cafe', CAFE]] as const) {
    const g1 = generate(b.opts, b.extra), g2 = generate({ ...b.opts, seed: nextSeed(b.opts.seed) }, b.extra, null, seenWith(new Set(), g1));
    [...g1.results, ...g2.results].forEach((r, i) => out.push({ label: `sheet ${name} ${i + 1} ${r.fp.family}/${r.fp.macro}`, doc: exportDoc(g1.content, r.page), type: b.opts.type }));
  }
  return out;
};

const seedDocs = (type: TypeId): Doc[] => {
  const out: Doc[] = [];
  const rand = rng(1000 + TYPE_IDS.indexOf(type));
  for (let s = 0; s < SEEDS; s++) {
    const seed = 1 + Math.floor(rand() * 2_000_000_000);
    const o: Options = { ...DEFAULTS, ...sampleFields(type), seed, dark: s % 3 === 2, colour: s % 4 === 3 ? COLOURS[(s >> 2) % COLOURS.length]! : null };
    const g = generate(o, s % 2 ? EXTRA : undefined);
    const r = g.results[s % g.results.length]!;
    out.push({ label: `${type} seed ${seed}${o.dark ? ' dark' : ''}${o.colour ? ' ' + o.colour : ''}${s % 2 ? ' +extra' : ''} #${(s % g.results.length) + 1} ${r.fp.family}/${r.fp.macro}`, doc: exportDoc(g.content, r.page), type });
  }
  return out;
};

/** The brand hue of a page set: the accent of its first option, read as the browser paints it. */
const accentHue = () => {
  const v = getComputedStyle(document.querySelector('.pg')!).getPropertyValue('--acc').trim();
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d')!; cx.fillStyle = v; cx.fillRect(0, 0, 1, 1);
  const d = cx.getImageData(0, 0, 1, 1).data;
  const f = (x: number) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const r = f(d[0]!), g = f(d[1]!), b = f(d[2]!);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return (Math.atan2(0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s) * 180 / Math.PI + 360) % 360;
};

/** The harmony colour's hue, when the page declares one (--har); null otherwise. */
const harmonyHue = () => {
  const v = getComputedStyle(document.querySelector('.pg')!).getPropertyValue('--har-h').trim();
  return v ? Number(v) : null;
};

/** CTAs (.b1) are painted in the brand hue. */
const ctaFaults = (o: { brand: number; tol: number }) => {
  const out: string[] = [];
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  for (const b of document.querySelectorAll<HTMLElement>('.pg .b1')) {
    const s = getComputedStyle(b); if (s.display === 'none') continue;
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = s.backgroundColor; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; if (d[3]! < 200) continue;
    const f = (x: number) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const r = f(d[0]!), g = f(d[1]!), bb = f(d[2]!);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bb), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bb), q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bb);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * q, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * q;
    const h = (Math.atan2(B, A) * 180 / Math.PI + 360) % 360, c = Math.hypot(A, B);
    const dd = Math.abs(((h - o.brand) % 360 + 360) % 360), dist = Math.min(dd, 360 - dd);
    if (c >= 0.035 && dist > o.tol) out.push(`cta: "${b.textContent!.trim()}" painted at hue ${Math.round(h)}, brand ${Math.round(o.brand)}`);
  }
  return out;
};

/** Recipe rule: every middle section carries at least MIN_WORDS words, unless it is a declared compact strip. */
const thinFaults = (min: number) => [...document.querySelectorAll<HTMLElement>('.pg > section.mid')]
  .filter(s => !s.matches('.strip,[data-compact]'))
  // Every word the section holds, closed answers included, counted text node by text node.
  .map(s => { const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); let n = 0; for (let t = w.nextNode(); t; t = w.nextNode()) n += (t.textContent!.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length; return { s, n }; })
  .filter(x => x.n < min).map(x => `thin: section.${x.s.className.split(' ').join('.')} "${(x.s.querySelector('h2')?.textContent ?? '').trim().slice(0, 30)}" has ${x.n} words`);

/** Recipe rule: every middle section declares its content field and section type, the type is one the recipe allows
 * for that field, and "How it works" heads only real steps. */
const recipeFaults = (allow: Record<string, string[]>) => [...document.querySelectorAll<HTMLElement>('.pg > section.mid')].flatMap(s => {
  const f = s.dataset.f, t = s.dataset.sec, h2 = (s.querySelector('h2')?.textContent ?? '').trim(), out: string[] = [];
  if (!f || !t) out.push(`recipe: section.${s.className.split(' ')[0]} declares no field or type`);
  else if (!allow[f]?.includes(t)) out.push(`recipe: ${f} may not fill a ${t} section`);
  if (/^how it works$/i.test(h2) && t !== 'steps') out.push(`recipe: "How it works" on a ${t} section`);
  return out;
});

/** Sebin, 12-14, group 10: no empty decorative box (a small painted box with no text, picture or drawn content), no
 * drop cap on a paragraph under three lines, and no number alone in a row of a group of numbers. Run at each width. */
const decorFaults = () => {
  const out: string[] = [];
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.classList.length ? '.' + [...el.classList].join('.') : ''}`;
  const painted = (s: CSSStyleDeclaration) => !/^(?:transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) || s.backgroundImage !== 'none'
    || ['Top', 'Right', 'Bottom', 'Left'].some(e => parseFloat(s.getPropertyValue(`border-${e.toLowerCase()}-width`)) > 0 && s.getPropertyValue(`border-${e.toLowerCase()}-style`) !== 'none');
  const drawn = (el: Element) => ['::before', '::after'].some(p => !/^(?:none|normal)$/.test(getComputedStyle(el, p).content));
  for (const el of document.querySelectorAll<HTMLElement>('.pg *')) {
    if (el.children.length || (el.textContent ?? '').trim() || el instanceof SVGElement || /^(?:IMG|HR|BR|INPUT|VIDEO|CANVAS)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if (r.width < 12 || r.height < 12 || r.width > 200 || r.height > 200 || s.display === 'none' || s.visibility === 'hidden') continue;
    if (painted(s) && !drawn(el)) out.push(`empty box: ${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  for (const el of document.querySelectorAll<HTMLElement>('.pg p, .pg blockquote')) {
    if (getComputedStyle(el, '::first-letter').float !== 'left') continue;
    const s = getComputedStyle(el), lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2;
    const lines = Math.round(el.getBoundingClientRect().height / lh);
    if (lines < 3) out.push(`drop cap: on ${lines} line${lines === 1 ? '' : 's'} "${el.textContent!.trim().slice(0, 30)}"`);
  }
  for (const g of document.querySelectorAll<HTMLElement>('.pg .sts, .pg .hsn')) {
    const rows = new Map<number, number>();
    for (const k of g.children) { const r = k.getBoundingClientRect(); if (r.width && r.height) rows.set(Math.round(r.top), (rows.get(Math.round(r.top)) ?? 0) + 1); }
    const counts = [...rows.values()];
    if (counts.length > 1 && Math.max(...counts) > 1 && counts.includes(1)) out.push(`stat alone: ${name(g)} rows of ${counts.join('+')}`);
  }
  return out;
};

const NO_MOTION = '*,*::before,*::after{animation:none!important;transition:none!important}';

async function check(page: Page, docs: Doc[], brandFrom: 'first' | 'self') {
  const faults: string[] = [];
  let brand = 0;
  for (const [i, d] of docs.entries()) {
    await page.setViewportSize({ width: WIDTHS.at(-1)!, height: 900 });
    await page.setContent(d.doc);
    await page.addStyleTag({ content: NO_MOTION });
    if (brandFrom === 'self' || i === 0) brand = await page.evaluate(accentHue);
    const harmony = await page.evaluate(harmonyHue);
    const once = new Set<string>();
    const add = (w: number | 'all', list: string[]) => { for (const f of list) { const k = f.replace(/ \(?\d+(\.\d+)?[^ ]*\)?$/, ''); if (!once.has(k)) { once.add(k); faults.push(`${d.label} @${w}: ${f}`); } } };
    add('all', await page.evaluate(paletteFaults, { brand, harmony, tol: TOL, neutral: NEUTRAL }));
    add('all', await page.evaluate(ctaFaults, { brand, tol: TOL }));
    add('all', await page.evaluate(thinFaults, MIN_WORDS));
    add('all', await page.evaluate(recipeFaults, fieldSecs(d.type)));
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      add(w, await page.evaluate(geometryFaults));
      add(w, await page.evaluate(decorFaults));
      add(w, (await page.evaluate(contrastFaults)).faults);
    }
  }
  return faults;
}

const kinds = (faults: string[]) => faults.reduce<Record<string, number>>((m, f) => { const k = /: (\w[\w -]*?):/.exec(f.slice(f.indexOf('@')))?.[1] ?? 'other'; m[k] = (m[k] ?? 0) + 1; return m; }, {});
const record = (name: string, n: number, faults: string[]) => {
  mkdirSync('test-results/layout', { recursive: true });
  writeFileSync(`test-results/layout/${name}.json`, JSON.stringify({ pages: n, faults: faults.length, kinds: kinds(faults), list: faults }, null, 1));
  console.log(`layout ${name}: ${n} pages × ${WIDTHS.length} widths, ${faults.length} faults ${JSON.stringify(kinds(faults))}`);
};

test.describe('Layout checker', () => {
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

  test('the checker finds planted faults (so a clean run means something)', async ({ page }) => {
    const docs = sheetDocs();
    const plant = (doc: string, css: string, html = '') => doc.replace('</style>', css + '</style>').replace('</nav>', '</nav>' + html);
    const bad: Doc[] = [
      { label: 'clipped button', type: 'clinic', doc: plant(docs[0]!.doc, '.pg .nv .nb{width:40px;overflow:hidden}') },
      { label: 'overlap', type: 'clinic', doc: plant(docs[0]!.doc, '.pg>section.mid{margin-top:-120px}') },
      { label: 'off screen', type: 'clinic', doc: plant(docs[0]!.doc, '.pg .hero h1{margin-left:-60px}') },
      { label: 'low contrast', type: 'clinic', doc: plant(docs[0]!.doc, '.pg footer small{color:#eee}') },
      { label: 'off palette', type: 'clinic', doc: plant(docs[0]!.doc, '.pg footer{border-top:3px solid #c026d3}') },
      { label: 'thin + recipe', type: 'cafe', doc: plant(docs[12]!.doc, '', '<section class="mid" data-f="feats" data-sec="steps"><h2>How it works</h2><p>Two words.</p></section>') },
      { label: 'empty tile', type: 'clinic', doc: plant(docs[0]!.doc, '', '<section class="mid strip" data-f="feats" data-sec="reasons"><h2>Care</h2><i class="ic"></i><p>One card with an empty icon tile and some words to read here.</p></section>') },
      { label: 'short drop cap', type: 'clinic', doc: plant(docs[0]!.doc, '.pg .hero .lead::first-letter{float:left;font-size:3em}') },
      { label: 'stat alone', type: 'clinic', doc: plant(docs[0]!.doc, '.pg .sts,.pg .hsn{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important}') },
    ];
    const found = await check(page, bad, 'self');
    for (const [k, re] of [['clipped button', /overflow-x|clipped/], ['overlap', /overlap/], ['off screen', /off screen/], ['low contrast', /contrast/], ['off palette', /palette/], ['thin + recipe', /thin/], ['thin + recipe', /recipe: feats may not fill a steps/],
      ['empty tile', /empty box: i\.ic/], ['short drop cap', /drop cap: on [12] line/], ['stat alone', /stat alone: section\.sts.* rows of 2\+1/]] as const)
      expect(found.some(f => f.startsWith(k + ' ') && re.test(f)), `${k} ${re}`).toBe(true);
  });

  test('contact-sheet pages: clinic and café, 12 options each', async ({ page }) => {
    test.setTimeout(600_000);
    const docs = sheetDocs();
    const clinic = await check(page, docs.slice(0, 12), 'first');
    const cafe = await check(page, docs.slice(12), 'first');
    const faults = [...clinic, ...cafe];
    record('sheets', docs.length, faults);
    expect(faults, faults.slice(0, 40).join('\n')).toEqual([]);
  });

  for (const type of TYPE_IDS) {
    test(`${SEEDS} random seeds: ${type}`, async ({ page }) => {
      test.setTimeout(1_800_000);
      const docs = seedDocs(type);
      const faults = await check(page, docs, 'self');
      record(type, docs.length, faults);
      expect(faults, faults.slice(0, 40).join('\n')).toEqual([]);
    });
  }
});
