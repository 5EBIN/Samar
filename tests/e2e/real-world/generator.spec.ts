// Real-world pass, landing page generator (Sebin, 2026-12-13): eight kinds of website, each in Clean, Editorial and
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

type Brief = { type: string; name: string; tag: string; sub: string; features: string[]; goal: 'sell' | 'lead' };
// Written for this test; feature counts vary (3 to 6) because the grid has to divide them.
const BRIEFS: Brief[] = [
  { type: 'SaaS', name: 'Shiftboard', tag: 'Rotas your team can swap themselves', sub: 'Plan shifts, swap them from a phone and see labour cost before you publish. Software for restaurants and clinics with 10 to 200 staff.', goal: 'sell',
    features: ['Drag-and-drop rota: Build next week in minutes from last week.', 'Shift swaps: Staff swap and you approve with one tap.', 'Labour cost: See wages against sales before you publish.', 'Time clock: Clock in from a shared tablet or a phone.', 'Leave: Requests and balances in one place.', 'Payroll export: CSV for the payroll tools you already use.'] },
  { type: 'Clinic', name: 'Marina Family Clinic', tag: 'Family doctors in Dubai Marina, open seven days', sub: 'GPs, paediatrics and vaccinations for the whole family. Same-day appointments and most insurance plans accepted.', goal: 'lead',
    features: ['Same-day appointments: Book before noon to be seen today.', 'Paediatrics: Check-ups and vaccinations from birth.', 'Insurance: Direct billing with most major plans.', 'Lab on site: Blood tests with results in 24 hours.', 'Teleconsult: Follow-ups by video from home.'] },
  { type: 'Restaurant', name: 'Qahwa House', tag: 'Specialty coffee and breakfast in Al Seef', sub: 'A small cafe and bakery by the creek: single-origin coffee, fresh bread every morning and a quiet table to work at.', goal: 'lead',
    features: ['Single-origin coffee: Roasted in small batches every week.', 'Bakery: Bread and pastries from 7 am.', 'Breakfast all day: Eggs, labneh and manakish.', 'Private room: Seats 12 for meetings and birthdays.'] },
  { type: 'Retail', name: 'Loom & Leaf', tag: 'Handwoven home textiles, made to last', sub: 'Cushions, throws and table linen woven by hand in small workshops. Free delivery across the UAE on orders over AED 300.', goal: 'sell',
    features: ['Handwoven: Every piece made on a hand loom.', 'Natural dyes: Plant-based colours that soften with time.', 'Free returns: 30 days, no questions.'] },
  { type: 'Portfolio', name: 'Noor Rahman Studio', tag: 'Architecture for quiet, light-filled homes', sub: 'An architect studio designing villas, courtyards and small public buildings across the Gulf. Selected projects and how we work.', goal: 'lead',
    features: ['Courtyard House: A family villa built around shade and cross-breeze.', 'Library Pavilion: A reading room for a school in Sharjah.', 'Studio process: Sketch, model, build, with you at every step.', 'Awards: Three regional design awards since 2021.'] },
  { type: 'Agency', name: 'Brightline Agency', tag: 'Websites and campaigns that bring in customers', sub: 'A small agency for growing brands: strategy, design, build and paid campaigns, measured against your sales, not clicks.', goal: 'lead',
    features: ['Strategy: Workshops to agree goals and audiences.', 'Brand: Logos, type and a design system you can grow.', 'Web: Fast sites built on tools your team can edit.', 'Campaigns: Search and social ads with weekly reports.', 'Content: Photo, video and copy in English and Arabic.', 'Analytics: Dashboards tied to revenue.'] },
  { type: 'Event', name: 'Dunes Sound Festival', tag: 'Three nights of music under the desert sky', sub: 'An open-air music festival with 40 artists on three stages, food trucks and camping. 14 to 16 February.', goal: 'sell',
    features: ['Three stages: Electronic, indie and acoustic sets each night.', 'Camping: Tents, showers and a quiet zone.', 'Food village: Thirty local food trucks.'] },
  { type: 'Course', name: 'Code Ready Academy', tag: 'Learn to code in 16 weeks, part-time', sub: 'An evening and weekend course for beginners: web basics to your first job-ready projects, with mentors who work in tech.', goal: 'sell',
    features: ['Live classes: Two evenings a week and Saturday mornings.', 'Mentors: Weekly one-to-one time with a working developer.', 'Projects: Build four portfolio projects.', 'Careers help: CV reviews and mock interviews.'] },
];
const STYLES = [['clean', 'Clean'], ['editorial', 'Editorial'], ['bold', 'Bold']] as const;
const BRAND = '#e11d48';
// Copy written for the bookkeeping sample that shows on every brief (a quality finding, not asserted).
const FINANCE = ['finance teams', 'bank feeds', 'chart of accounts', 'Close next month', 'Built for the whole month', 'your next close', 'Northwind', 'Ledgerly', 'month-end', 'receipt'];

/** Hard rules on one rendered page (.pg): proof before pricing, no two coloured bands in a row, and every item grid
 * fully filled (the cells its items take are a multiple of its columns). Runs in the app and in the exported page. */
const RULES_JS = `window.__lkRules = (pg) => {
  const out = [], secs = [...pg.children];
  const kind = el => el.matches('nav') ? 'nav' : el.matches('footer') ? 'foot' : el.querySelector('.pr, table') ? 'price'
    : el.matches('.qb, .pq') || el.querySelector('figure') ? 'quote' : el.matches('.lgs') ? 'logos' : el.matches('.sts') ? 'stats'
    : el.matches('.cta, .ctq') ? 'cta' : el.matches('.hero') ? 'hero' : el.matches('.fq') || el.querySelector('details') || /Questions/.test(el.querySelector('h2')?.textContent || '') ? 'faq' : 'feat';
  const ks = secs.map(kind), pi = ks.indexOf('price');
  if (pi >= 0 && !ks.slice(0, pi).includes('quote')) out.push('pricing before proof: ' + ks.join(' '));
  const band = e => e.matches('.dk, .cta');
  for (let i = 1; i < secs.length; i++) if (band(secs[i - 1]) && band(secs[i])) out.push('two coloured bands in a row: ' + ks[i - 1] + ', ' + ks[i]);
  const span = v => { const m = /span (\\d+)/.exec(v); return m ? +m[1] : 1; };
  for (const g of pg.querySelectorAll('.g, .bn, .st, .sts')) {
    const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
    let cells = 0;
    for (const c of g.children) { const cs = getComputedStyle(c); cells += Math.min(Math.max(span(cs.gridColumnStart), span(cs.gridColumnEnd)), cols) * Math.max(span(cs.gridRowStart), span(cs.gridRowEnd)); }
    if (cells % cols) out.push(cols + ' columns for ' + g.children.length + ' items (' + cells + ' cells) in the "' + (g.closest('section')?.querySelector('h2')?.textContent || '') + '" section');
  }
  return { rules: out, kinds: ks };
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

async function thumbRules(page: Page) {
  await page.evaluate(RULES_JS);
  return page.locator('.ugt .ugs').evaluateAll(els => els.map(el => (window as unknown as { __lkRules: (p: Element) => { rules: string[]; kinds: string[] } }).__lkRules(el.shadowRoot!.querySelector('.pg')!)));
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
  for (const width of [390, 720, 1280]) {
    await pg.setViewportSize({ width, height: 900 });
    if (!out.length) await pg.goto(url, { waitUntil: 'load' });
    await pg.evaluate(() => document.fonts.ready);
    await pg.evaluate(RULES_JS);
    const overflow = await pg.evaluate(OVERFLOW_JS) as string[];
    const { rules } = await pg.evaluate(() => (window as unknown as { __lkRules: (p: Element) => { rules: string[] } }).__lkRules(document.querySelector('.pg')!));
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
  return { out, reqs, errs, shots, info };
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
  await expect(info(page)).toContainText(s.brand ? /^Your colour \(hue \d+\)/ : /^Matched mood: /);
  await expect(info(page)).toContainText(`style: ${styleName} · 6 distinct picks`);
  await expect.poll(() => previewVar(page, '--bg')).toMatch(s.dark ? /^oklch\(15% / : /^oklch\(99\.3% /);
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
  expect(png.readUInt32BE(20)).toBeGreaterThan(1500);
  return { file: html.path, doc, png: png.length, tokens: tok };
}

const csvQ = (s: string) => `"${s.replace(/"/g, '""')}"`;

test.describe('real-world landing page generator', () => {
  for (const b of BRIEFS) {
    test(`Generator: ${b.type} (${b.features.length} features, ${b.goal === 'sell' ? 'with pricing' : 'leads'}) in Clean, Editorial, Bold, light and dark, brief colour and ${BRAND}`, async ({ page, browser, rec }) => {
      test.setTimeout(900_000);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('/featured/landing-page-generator');
      await hydrated(page, '#ugn');
      await rec.step(`${b.type}: brief`, 'real', () => fillBrief(page, b));
      rec.note(`${b.type}: ${await info(page).textContent()}`);

      const violations: string[] = [], overflow: string[] = [], standaloneErr: string[] = [], finance = new Set<string>();
      const firstBrand = { done: false };
      for (const [style, styleName] of STYLES) for (const dark of [false, true]) for (const brand of [false, true]) {
        const s = { style, dark, brand }, label = `${b.type} · ${styleName} · ${dark ? 'dark' : 'light'} · ${brand ? BRAND : 'brief colour'}`;
        await rec.step(label, 'real', async () => {
          await setUp(page, s, styleName, firstBrand);
          const thumbs = await thumbRules(page);
          thumbs.forEach((t, i) => t.rules.forEach(r => violations.push(`${label} · option ${i + 1}: ${r}`)));
          if (b.goal === 'lead') expect(thumbs.every(t => !t.kinds.includes('price'))).toBe(true);
          const ex = await exports(page, rec, b, s, styleName);
          const shot = !dark && !brand ? `generator ${b.type} ${styleName}` : undefined;
          const st = await standalone(browser, ex.file, shot);
          for (const o of st.out) { o.overflow.forEach(x => overflow.push(`${label} at ${o.width}: ${x}`)); o.rules.forEach(x => violations.push(`${label} · exported at ${o.width}: ${x}`)); }
          st.errs.forEach(e => standaloneErr.push(`${label}: ${e}`));
          expect(st.reqs, `${label}: requests from the exported page`).toEqual([]);
          expect(st.info.title).toBe(b.name);
          expect(st.info.h1).toBe(b.tag);
          for (const f of FINANCE) if (st.info.text.includes(f)) finance.add(f);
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
      if (finance.size) rec.note(`${b.type}: bookkeeping sample copy in the exported pages: ${[...finance].join(', ')}`);
      rec.note(`${b.type}: ${violations.length} hard-rule violations, ${overflow.length} overflow findings, ${standaloneErr.length} errors in the exported pages`);
      violations.slice(0, 40).forEach(v => rec.note(`Rule: ${v}`));
      rec.r.overflow.push(...overflow);
      expect(standaloneErr, 'errors in the exported pages').toEqual([]);
      expect(overflow, 'overflow in the exported pages').toEqual([]);
      expect(rec.r.overflow.filter(x => !overflow.includes(x)), 'overflow in the tool').toEqual([]);
      expect(violations, 'hard rules').toEqual([]);
    });
  }
});
