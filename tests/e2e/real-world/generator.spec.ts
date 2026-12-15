// Real-world pass, landing page generator (Sebin, 2026-12-13): eight kinds of website, each in Minimal, Editorial and
// Bold, light and dark, with the colour picked from the brief and with a chosen brand colour. For each of the 96 sets
// the hard rules are checked on all six options; option 1 is exported and the HTML is opened on its own (a file:// page
// in a fresh browser context) at 390, 720 and 1280 wide; PNG, tokens JSON and CSS variables are checked; and the content
// CSV goes out, is edited and comes back in. One screenshot per type and style goes into the report.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import { parseCsv } from '../../../lib/csv';
import { expect, hydrated, OUT, slug, test, type Recorder } from './helpers';
import { BRIEFS, foreignTo, GOAL_BUTTONS, type Brief } from '../../fixtures/uigen-briefs';
import { SAMPLES, TYPE_IDS, TYPE_NAMES } from '../../../engines/sitegen/types';

const STYLES = [['minimal', 'Minimal'], ['editorial', 'Editorial'], ['bold', 'Bold']] as const;
const BRAND = '#e11d48';
/** A sample term found in a page's text: all-capital terms (AED) match as written, the rest in any case. */
const sampleIn = (text: string, terms: string[]) => terms.filter(t => t === t.toUpperCase() ? text.includes(t) : text.toLowerCase().includes(t.toLowerCase()));

/** Hard rules on one rendered page (.pg): proof before pricing, no two coloured bands in a row, and every item grid
 * fully filled (the cells its items take are a multiple of its columns). Runs in the app and in the exported page. */
const RULES_JS = `window.__lkRules = (pg) => {
  const out = [], secs = [...pg.children];
  const kind = el => el.matches('nav') ? 'nav' : el.matches('footer') ? 'foot' : el.querySelector('.pr, table') ? 'price'
    : el.matches('.qb, .pq') || el.querySelector('figure') ? 'quote' : el.matches('.lgs') ? 'logos' : el.matches('.sts') ? 'stats'
    : el.matches('.cta, .ctq') ? 'cta' : el.matches('.hero') ? 'hero' : el.matches('.fq') || el.querySelector('details') || /Questions/.test(el.querySelector('h2')?.textContent || '') ? 'faq' : 'feat';
  const ks = secs.map(kind), pi = ks.indexOf('price');
  if (pi >= 0 && ks.includes('quote') && !ks.slice(0, pi).includes('quote')) out.push('pricing before proof: ' + ks.join(' '));
  const band = e => e.matches('.dk, .cta');
  for (let i = 1; i < secs.length; i++) if (band(secs[i - 1]) && band(secs[i])) out.push('two coloured bands in a row: ' + ks[i - 1] + ', ' + ks[i]);
  const span = v => { const m = /span (\\d+)/.exec(v); return m ? +m[1] : 1; };
  for (const g of pg.querySelectorAll('.g, .bn, .st, .sts')) {
    const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
    let cells = 0;
    for (const c of g.children) { const cs = getComputedStyle(c); cells += Math.min(Math.max(span(cs.gridColumnStart), span(cs.gridColumnEnd)), cols) * Math.max(span(cs.gridRowStart), span(cs.gridRowEnd)); }
    if (cells % cols) out.push(cols + ' columns for ' + g.children.length + ' items (' + cells + ' cells) in the "' + (g.closest('section')?.querySelector('h2')?.textContent || '') + '" section');
  }
  // Content checks (Sebin, 2026-12-13): the page's text, its buttons, and any section with nothing in it.
  const empty = secs.filter(el => !(el.textContent || '').trim() && !el.querySelector('img, .slot')).map((el, i) => ks[secs.indexOf(el)] + ' ' + i);
  const buttons = [...pg.querySelectorAll('.b1, .b2')].map(b => (b.textContent || '').trim());
  return { rules: out, kinds: ks, text: pg.textContent || '', buttons, empty, slots: pg.querySelectorAll('.slot').length, arts: pg.querySelectorAll('.art svg').length, imgs: [...pg.querySelectorAll('img')].map(i => i.getAttribute('src')?.slice(0, 22)) };
};`;

/** Anything wider than the window in a standalone page (the logo marquee and the price table scroll on purpose). */
const OVERFLOW_JS = `(() => {
  const W = document.documentElement.clientWidth, o = [];
  if (document.documentElement.scrollWidth > W + 1) o.push('page scrolls sideways (' + document.documentElement.scrollWidth + ' > ' + W + ')');
  for (const el of document.querySelectorAll('.pg *')) {
    if (el.closest('.mq, .sc')) continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > W + 1 || r.left < -1)) o.push(el.tagName.toLowerCase() + ' "' + (el.textContent || '').trim().slice(0, 40) + '" ' + Math.round(r.left) + ' to ' + Math.round(r.right) + ' of ' + W);
  }
  return o.slice(0, 8);
})()`;

const SHOTS = path.join(OUT, 'screenshots');

type Checked = { rules: string[]; kinds: string[]; text: string; buttons: string[]; empty: string[]; slots: number; arts: number; imgs: string[] };
async function thumbRules(page: Page) {
  await page.evaluate(RULES_JS);
  return page.locator('.ugt .ugs').evaluateAll(els => els.map(el => (window as unknown as { __lkRules: (p: Element) => Checked }).__lkRules(el.shadowRoot!.querySelector('.pg')!)));
}
/** What a generated page must not hold: text from the demo's sample, an empty section, a button off the goal. */
function contentFaults(where: string, c: Checked, b: Brief, buttons: readonly string[] = GOAL_BUTTONS[b.goal]): string[] {
  return [
    ...sampleIn(c.text, foreignTo(b)).map(t => `${where}: sample text "${t}"`),
    ...c.empty.map(e => `${where}: empty section (${e})`),
    ...c.buttons.filter(x => !buttons.includes(x)).map(x => `${where}: button "${x}" is not one of ${buttons.join(', ')}`),
    ...(c.buttons.length ? [] : [`${where}: no button`]),
  ];
}

/** Opens an exported HTML file on its own, in a fresh context, at three widths. */
async function standalone(browser: Browser, file: string, shotName?: string) {
  const ctx = await browser.newContext();
  const pg = await ctx.newPage(), url = pathToFileURL(path.resolve(file)).href;
  const reqs: string[] = [], errs: string[] = [];
  pg.on('request', q => { if (q.url() !== url && !q.url().startsWith('data:')) reqs.push(q.url()); });
  pg.on('pageerror', e => errs.push(e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const out: { width: number; overflow: string[]; rules: string[] }[] = [], shots: { width: number; path: string }[] = [];
  let checked: Checked | null = null, height1280 = 0;
  for (const width of [390, 720, 1280]) {
    await pg.setViewportSize({ width, height: 900 });
    if (!out.length) await pg.goto(url, { waitUntil: 'load' });
    await pg.evaluate(() => document.fonts.ready);
    await pg.evaluate(RULES_JS);
    const overflow = await pg.evaluate(OVERFLOW_JS) as string[];
    const ck = await pg.evaluate(() => (window as unknown as { __lkRules: (p: Element) => Checked }).__lkRules(document.querySelector('.pg')!));
    const { rules } = ck;
    checked ??= ck;
    if (width === 1280) height1280 = await pg.evaluate(() => document.querySelector('.pg')!.getBoundingClientRect().height);
    out.push({ width, overflow, rules: width === 390 ? [] : rules });
    if (shotName && width !== 720) {
      fs.mkdirSync(SHOTS, { recursive: true });
      const p = path.join(SHOTS, `${slug(shotName)}-${width}.jpg`);
      const h = await pg.evaluate(() => document.documentElement.scrollHeight);
      await pg.screenshot({ path: p, type: 'jpeg', quality: 70, fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(h, 4200) } });
      shots.push({ width, path: p });
    }
  }
  const info = await pg.evaluate(() => ({ title: document.title, h1: document.querySelector('h1')?.textContent ?? '', text: document.body.innerText }));
  await ctx.close();
  return { out, reqs, errs, shots, info, checked: checked!, height1280 };
}

/** The tool's current set: info line, preview background, so a test can wait for a change to show. */
const info = (page: Page) => page.locator('.ug2 > p.note').first();
const previewVar = (page: Page, v: string) => page.locator('.ugpv').evaluate((el, n) => getComputedStyle(el.shadowRoot!.querySelector('.pg')!).getPropertyValue(n).trim(), v);

async function fillBrief(page: Page, b: Brief) {
  await page.locator('#ugn').fill(b.name);
  await page.locator('#ugt').fill(b.tag);
  await page.locator('#ugs').fill(b.sub);
  await page.locator('#ugf').fill(b.features.join('\n'));
  await page.locator('#ugg').selectOption(b.goal);
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect.poll(() => page.locator('.ugpv').evaluate(el => el.shadowRoot!.querySelector('h1')!.textContent)).toBe(b.tag);
}

type Set = { style: string; dark: boolean; brand: boolean };
async function setUp(page: Page, s: Set, styleName: string, firstBrand: { done: boolean }) {
  await page.locator('#ugy').selectOption(s.style);
  const dark = page.getByLabel('Dark version');
  if ((await dark.isChecked()) !== s.dark) await dark.click();
  const auto = page.getByLabel('Pick from the brief');
  if (s.brand) {
    if (!firstBrand.done) { await page.locator('#ugcol').fill(BRAND); firstBrand.done = true; }
    else if (await auto.isChecked()) await auto.click();
  } else if (!(await auto.isChecked())) await auto.click();
  await expect(info(page)).toContainText(s.brand ? /^Your colour \(hue \d+\)/ : /^(Matched mood: \w+|Colour for the business type) \(hue \d+\)/);
  await expect(info(page)).toContainText(`style: ${styleName} · 6 distinct picks`);
  await expect.poll(() => previewVar(page, '--bg')).toMatch(s.dark ? /^oklch\(1[1-9](\.\d+)?% / : /^oklch\(9[7-9](\.\d+)?% /);
  await expect(page.locator('.ugt')).toHaveCount(6);
}

/** Exports option 1 as HTML, tokens, CSS variables and PNG, and checks each against the page in the preview. */
async function exports(page: Page, rec: Recorder, b: Brief, s: Set, styleName: string) {
  const base = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const html = await rec.download(() => page.getByRole('button', { name: 'Export HTML' }).click());
  expect(html.name).toBe(`${base}-page.html`);
  const doc = html.bytes.toString('utf8');
  expect(doc).toMatch(/@font-face\{font-family:'DM Sans'[^}]*src:url\(data:font\/woff2;base64,/);
  expect(doc).not.toMatch(/https?:\/\//);
  const tok = JSON.parse((await rec.download(() => page.getByRole('button', { name: 'Tokens JSON' }).click())).bytes.toString('utf8'));
  expect(tok.mode).toBe(s.dark ? 'dark' : 'light');
  expect(tok.style).toBe(styleName);
  expect(Object.keys(tok.color).sort()).toEqual(['acc', 'alt', 'bg', 'deep', 'ink', 'line', 'mute', 'on', 'soft']);
  expect(tok.color.acc).toBe(await previewVar(page, '--acc'));
  expect(tok.color.bg).toBe(await previewVar(page, '--bg'));
  const hue = (await info(page).textContent())!.match(/hue (\d+)\)/)![1];
  expect(tok.color.acc).toMatch(new RegExp(` ${hue}\\)$`));
  const css = (await rec.download(() => page.getByRole('button', { name: 'CSS variables' }).click())).bytes.toString('utf8');
  for (const [k, v] of Object.entries(tok.color)) expect(css).toContain(`--color-${k}: ${v};`);
  expect(css).toContain(`--radius: ${tok.radius.basePx}px;`);
  expect(css.match(/--text-\d: [\d.]+px;/g)).toHaveLength(5);
  const png = (await rec.download(() => page.getByRole('button', { name: 'PNG' }).click())).bytes;
  expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(1280);
  // A full page, not the window: checked against the exported page's own height at 1280 after it opens.
  expect(png.readUInt32BE(20)).toBeGreaterThan(900);
  return { file: html.path, doc, png: png.length, pngHeight: png.readUInt32BE(20), tokens: tok };
}

const csvQ = (s: string) => `"${s.replace(/"/g, '""')}"`;

test.describe('real-world landing page generator', () => {
  for (const b of BRIEFS) {
    test(`Generator: ${b.type} (${b.features.length} features, ${b.goal === 'sell' ? 'with pricing' : 'leads'}) in Minimal, Editorial, Bold, light and dark, brief colour and ${BRAND}`, async ({ page, browser, rec }) => {
      test.setTimeout(900_000);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('/featured/landing-page-generator');
      await hydrated(page, '#ugn');
      await rec.step(`${b.type}: brief`, 'real', () => fillBrief(page, b));
      rec.note(`${b.type}: ${await info(page).textContent()}`);

      const violations: string[] = [], overflow: string[] = [], standaloneErr: string[] = [], faults: string[] = [];
      const firstBrand = { done: false };
      for (const [style, styleName] of STYLES) for (const dark of [false, true]) for (const brand of [false, true]) {
        const s = { style, dark, brand }, label = `${b.type} · ${styleName} · ${dark ? 'dark' : 'light'} · ${brand ? BRAND : 'brief colour'}`;
        await rec.step(label, 'real', async () => {
          await setUp(page, s, styleName, firstBrand);
          const thumbs = await thumbRules(page);
          thumbs.forEach((t, i) => t.rules.forEach(r => violations.push(`${label} · option ${i + 1}: ${r}`)));
          if (b.goal === 'lead') expect(thumbs.every(t => !t.kinds.includes('price'))).toBe(true);
          thumbs.forEach((t, i) => faults.push(...contentFaults(`${label} · option ${i + 1}`, t, b)));
          const ex = await exports(page, rec, b, s, styleName);
          const shot = !dark && !brand ? `generator ${b.type} ${styleName}` : undefined;
          const st = await standalone(browser, ex.file, shot);
          for (const o of st.out) { o.overflow.forEach(x => overflow.push(`${label} at ${o.width}: ${x}`)); o.rules.forEach(x => violations.push(`${label} · exported at ${o.width}: ${x}`)); }
          st.errs.forEach(e => standaloneErr.push(`${label}: ${e}`));
          expect(st.reqs, `${label}: requests from the exported page`).toEqual([]);
          expect(st.info.title).toBe(b.name);
          expect(st.info.h1).toBe(b.tag);
          faults.push(...contentFaults(`${label} · exported`, st.checked, b));
          expect(Math.abs(ex.pngHeight - st.height1280), `${label}: PNG height ${ex.pngHeight} against the page's ${st.height1280}`).toBeLessThanOrEqual(4);
          // No image given: every image in the page is the plain box marked Add your image.
          expect(st.checked.imgs).toEqual([]);
          expect(st.info.text).not.toMatch(/sample/i);
          for (const x of st.shots) rec.r.shots.push({ name: shot!, width: x.width, path: x.path });
        });
      }

      // Content CSV out, edited as in a spreadsheet, back in: new headline in Arabic, a cell a spreadsheet would run as a
      // formula, a fifth question. Then out again: the formula cell is guarded, the rest is unchanged.
      await page.locator('#ugy').selectOption('bold');
      await expect(info(page)).toContainText('style: Bold');
      const out1 = await rec.download(() => page.getByRole('button', { name: 'Export CSV' }).click());
      const text1 = out1.bytes.toString('utf8');
      expect(text1.charCodeAt(0)).toBe(0xfeff);
      const rows = parseCsv(text1.slice(1));
      expect(rows[0]).toEqual(['section', 'field', 'text']);
      const get = (s: string, f: string) => rows.find(r => r[0] === s && r[1] === f)?.[2];
      expect(get('brand', 'name')).toBe(b.name);
      expect(get('feature 1', 'title')).toBe(b.features[0]!.split(':')[0]);
      const arabic = 'أهلاً بكم في ' + b.name;
      const edited = rows.map(r => r[0] === 'hero' && r[1] === 'headline' ? [r[0], r[1], arabic] : r[0] === 'feature 2' && r[1] === 'title' ? [r[0], r[1], '=HYPERLINK("http://x.test")'] : r);
      const nFaq = rows.filter(r => /^faq \d+$/.test(r[0]!) && r[1] === 'question').length;
      edited.push([`faq ${nFaq + 1}`, 'question', 'Is there parking?'], [`faq ${nFaq + 1}`, 'answer', 'Yes, free parking for visitors.']);
      const editedFile = path.join(OUT, 'files', slug(rec.r.title), `${slug(b.name)}-content-edited.csv`);
      fs.writeFileSync(editedFile, edited.map(r => r.map(csvQ).join(',')).join('\r\n') + '\r\n');
      await rec.step(`${b.type}: CSV import`, 'edge', async () => {
        await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles(editedFile);
        await expect.poll(() => page.locator('.ugpv').evaluate(el => el.shadowRoot!.querySelector('h1')!.textContent)).toBe(arabic);
      });
      expect(await page.locator('#ugt').inputValue()).toBe(arabic);
      const thumbs = await thumbRules(page);
      thumbs.forEach((t, i) => t.rules.forEach(r => violations.push(`${b.type} · Bold after CSV import (${nFaq + 1} questions) · option ${i + 1}: ${r}`)));
      rec.note(`${b.type}: after the CSV import, ${thumbs.filter(t => t.kinds.includes('faq')).length} of 6 Bold options show the questions`);
      const pv = await page.locator('.ugpv').evaluate(el => el.shadowRoot!.querySelector('.pg')!.textContent ?? '');
      if (pv.includes('HYPERLINK')) expect(pv).toContain('=HYPERLINK("http://x.test")'); // shown as text, never run
      const text2 = (await rec.download(() => page.getByRole('button', { name: 'Export CSV' }).click())).bytes.toString('utf8');
      const rows2 = parseCsv(text2.slice(1));
      const get2 = (s: string, f: string) => rows2.find(r => r[0] === s && r[1] === f)?.[2];
      expect(get2('hero', 'headline')).toBe(arabic);
      expect(get2('feature 2', 'title')).toBe(`'=HYPERLINK("http://x.test")`);
      expect(get2(`faq ${nFaq + 1}`, 'question')).toBe('Is there parking?');
      // Every other cell comes back as it went in (the export orders sections its own way, so compare as sets).
      const rest = (rs: string[][]) => rs.filter(r => !['hero', 'feature 2'].includes(r[0]!) || r[1] !== 'headline' && r[1] !== 'title').map(r => JSON.stringify(r)).sort();
      expect(rest(rows2)).toEqual(rest(edited));

      // The tool itself on a phone.
      await rec.shots(`generator tool ${b.type}`);
      rec.note(`${b.type}: ${faults.length} content faults (sample text, empty sections, buttons off the goal)`);
      faults.slice(0, 20).forEach(v => rec.note(`Content: ${v}`));
      rec.note(`${b.type}: ${violations.length} hard-rule violations, ${overflow.length} overflow findings, ${standaloneErr.length} errors in the exported pages`);
      violations.slice(0, 40).forEach(v => rec.note(`Rule: ${v}`));
      rec.r.overflow.push(...overflow);
      expect(standaloneErr, 'errors in the exported pages').toEqual([]);
      expect(overflow, 'overflow in the exported pages').toEqual([]);
      expect(rec.r.overflow.filter(x => !overflow.includes(x)), 'overflow in the tool').toEqual([]);
      expect(violations, 'hard rules').toEqual([]);
      expect(faults, 'sample text, empty sections, buttons').toEqual([]);
    });
  }
});

// Sebin, 2026-12-13: pages hold only what the brief gives. The cleared form, the brief's own button text, the user's own
// image, and pricing that shows only with plans and a quote before it.
test.describe('real-world landing page generator: content only from the brief', () => {
  test('Generator: sample label, fewer pages with a reason, own button text, own image, pricing only with plans', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/featured/landing-page-generator');
    await hydrated(page, '#ugn');
    await expect(page.getByText('Sample brief (Café): Corner Bean is made up.')).toBeVisible();
    // Each business type swaps in its own sample while the form holds a sample (Sebin, 12-13).
    await rec.step('Business type picks a matching sample', 'real', async () => {
      for (const t of TYPE_IDS) {
        await page.locator('#ugty').selectOption(t);
        await expect(page.locator('#ugn')).toHaveValue(SAMPLES[t].name);
        await expect(page.getByText(`Sample brief (${TYPE_NAMES[t]}): ${SAMPLES[t].name} is made up.`)).toBeVisible();
        await expect(page.locator('.ugt')).toHaveCount(6);
      }
    });
    await page.locator('#ugty').selectOption('saas');

    const empty: Brief = { type: 'Empty', name: '', tag: '', sub: '', features: [], goal: 'sell' };
    await rec.step('Clear sample: an empty brief', 'edge', async () => {
      await page.getByRole('button', { name: 'Clear sample' }).click();
      await expect(page.locator('#ugn')).toHaveValue('');
      // Group 3 (Sebin, 12-13): the type stays SaaS, so its recipe picks its families (Minimal first) and names its own
      // sections (plans, questions) first. Group 7: with the style on auto, three families give six different pages.
      // Group 9 (Sebin, 12-14): plus one family outside the type's list (here Editorial).
      await expect(info(page)).toContainText(/^Colour for the business type \(hue \d+\) · style: Minimal, Swiss, Bold, Editorial · 6 distinct picks/);
      await expect(page.locator('.ugt')).toHaveCount(6);
      await expect(page.getByText('Sample brief')).toHaveCount(0);
      // With the style fixed, the empty brief has fewer pages, and the line says why and what to add.
      await page.locator('#ugy').selectOption('minimal');
      await expect(info(page)).toContainText(/style: Minimal · ([1-5]) distinct picks\. Only \1 different pages fit this brief; add features, plans, questions, customer quotes, stats, customer logos, services with prices, photos or an audience for more\./);
      const n = +(await info(page).textContent())!.match(/Minimal · (\d) distinct/)![1]!;
      await expect(page.locator('.ugt')).toHaveCount(n);
    });
    let thumbs = await thumbRules(page);
    expect(thumbs.flatMap((t, i) => contentFaults(`empty brief · option ${i + 1}`, t, empty))).toEqual([]);
    expect(thumbs.map(t => t.kinds.join(' '))).toEqual(expect.arrayContaining(['nav hero cta foot']));
    expect(thumbs.every(t => t.kinds.join(' ') === 'nav hero cta foot')).toBe(true);
    rec.note(`Empty brief: ${await info(page).textContent()}`);
    await page.locator('#ugy').selectOption('auto');

    const clinic = BRIEFS.find(x => x.type === 'Clinic')!;
    await rec.step('Clinic brief with its own button text', 'real', async () => {
      await fillBrief(page, clinic);
      await page.locator('#ugb').fill('Book an appointment');
      await page.getByRole('button', { name: 'Generate', exact: true }).click();
      await expect(info(page)).toContainText('6 distinct picks');
      await expect(info(page)).not.toContainText('Only');
    });
    thumbs = await thumbRules(page);
    expect(thumbs.flatMap((t, i) => contentFaults(`clinic · option ${i + 1}`, t, clinic, ['Book an appointment', 'Book a call']))).toEqual([]);
    expect(thumbs.some(t => t.buttons.includes('Book an appointment'))).toBe(true);
    expect(thumbs.flatMap(t => t.buttons)).not.toContain('Contact us');

    const img = path.join('tests/fixtures/real-world/web/coffee.png');
    await rec.step('Own image in the hero', 'real', async () => {
      await page.locator('#ugif').setInputFiles(img);
      await expect(page.getByText('1. 600 × 400 px (hero)')).toBeVisible();
    });
    thumbs = await thumbRules(page);
    const withImg = thumbs.filter(t => t.imgs.length);
    expect(withImg.length).toBeGreaterThan(0);
    for (const t of thumbs) { expect(t.slots).toBe(0); for (const s of t.imgs) expect(s).toBe('data:image/png;base64,'); }
    const html = (await rec.download(async () => {
      const i = thumbs.findIndex(t => t.imgs.length);
      await page.getByRole('button', { name: `Option ${i + 1}`, exact: true }).click();
      await page.getByRole('button', { name: 'Export HTML' }).click();
    })).bytes.toString('utf8');
    expect(html).toMatch(/<img class="im(?: band)?" src="data:image\/png;base64,[A-Za-z0-9+/]+=*" alt="Marina Family Clinic" width="600" height="400">/);
    expect(html).not.toMatch(/https?:\/\//);
    await rec.shots('generator own image clinic');
    await page.getByRole('button', { name: 'Remove all photos' }).click();
    thumbs = await thumbRules(page);
    expect(thumbs.every(t => !t.imgs.length)).toBe(true);
    // Group 7: without a photo, drawn artwork takes the place of the old "Add your image" box.
    expect(thumbs.every(t => t.slots === 0)).toBe(true);
    expect(thumbs.some(t => t.arts > 0)).toBe(true);

    // A course that sells: no plans, no pricing section; with plans but no quote, pricing on every page (Sebin, 12-13); with
    // plans and quotes, pricing on every page after the quote, every plan's button the goal's.
    const course = BRIEFS.find(x => x.type === 'Course')!;
    await fillBrief(page, course);
    await page.locator('#ugb').fill('');
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(info(page)).toContainText('6 distinct picks');
    expect((await thumbRules(page)).every(t => !t.kinds.includes('price'))).toBe(true);
    const dir = path.join(OUT, 'files', slug(rec.r.title));
    fs.mkdirSync(dir, { recursive: true });
    const plansCsv = ['section,field,text', 'plan 1,name,Evening', 'plan 1,price,"6,900 per term"', 'plan 1,includes,Two evenings a week; Mentor time',
      'plan 2,name,Weekend', 'plan 2,price,"5,400 per term"', 'plan 2,includes,Saturday mornings; Mentor time'];
    const quotesCsv = ['quote 1,text,I got my first developer job two months after the course.', 'quote 1,name,Sara M.', 'quote 1,role,Graduate, spring cohort',
      'quote 2,text,The mentors made the difference.', 'quote 2,name,Ravi P.', 'quote 2,role,Graduate'];
    for (const name of ['plans-only', 'plans-and-quotes'] as const) {
      const lines = name === 'plans-only' ? plansCsv : [...plansCsv, ...quotesCsv];
      const f = path.join(dir, `course-${name}.csv`);
      fs.writeFileSync(f, lines.join('\n') + '\n');
      await rec.step(`Course: CSV with ${name}`, 'edge', async () => {
        await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles(f);
        await expect(page.getByText(`Content imported from course-${name}.csv`)).toBeVisible();
      });
      const t2 = await thumbRules(page);
      expect(t2.every(t => t.kinds.includes('price'))).toBe(true);
      for (const t of t2) {
        if (t.kinds.includes('quote')) expect(t.kinds.indexOf('quote')).toBeLessThan(t.kinds.indexOf('price'));
        else expect(name).toBe('plans-only');
        expect(t.rules).toEqual([]);
      }
      expect(t2.flatMap((t, i) => contentFaults(`course ${name} · option ${i + 1}`, t, course))).toEqual([]);
      rec.note(`Course with ${name}: ${await info(page).textContent()} · ${t2.filter(t => t.kinds.includes('price')).length} of ${t2.length} with pricing`);
    }
    await rec.shots('generator course pricing');
  });
});
