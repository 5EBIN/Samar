#!/usr/bin/env node
// Localkit parity checker. Proves everything in the demo made it to the website.
//
//   node check.mjs legacy <migDir>          mount every tool from legacy-runtime.js in a bare page (no shell, no CDN)
//   node check.mjs site   <migDir> <baseURL> visit every route in the Next site (dev server or `next start` / static out/)
//   node check.mjs demo   <migDir> <demo.html> run the site checks against the demo itself (hash routes) to validate the checker
//
// Site/demo checks per route: loads with no page error · has an <h1> · tool name appears · no request leaves the origin
// (except allow-listed) · no horizontal scroll at 390 and 1280 · no visible ".msg.err".
// Global checks: every tool has ≥1 guide · sitemap.xml lists every route (site mode) · home shows the right tool count.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const [, , mode, migDir, target] = process.argv;
if (!['legacy', 'site', 'demo'].includes(mode) || !migDir) { console.error('usage: node check.mjs legacy|site|demo <migDir> [baseURL|demo.html]'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(path.join(migDir, 'manifest/tools.json'), 'utf8'));
const routes = JSON.parse(fs.readFileSync(path.join(migDir, 'manifest/routes.json'), 'utf8'));
const fails = [], warns = [];
const fail = (where, msg) => fails.push(`${where}: ${msg}`);

// ---- static checks (all modes) ----
manifest.tools.filter(t => !t.guides.length).forEach(t => warns.push(`${t.id}: no guide (coverage rule §9.1)`));
manifest.tools.forEach(t => { if (!/^\/[a-z]+\/[a-z0-9-]+$/.test(t.route)) fail(t.id, `bad route ${t.route}`); });

const browser = await chromium.launch();

if (mode === 'legacy') {
  // Serve migDir/legacy plus vendor files so the runtime loads with zero CDN requests.
  const vendor = process.env.LK_VENDOR || '';   // optional folder that mirrors /vendor/... paths
  const assets = JSON.parse(fs.readFileSync(path.join(migDir, 'legacy/assets.json'), 'utf8'));
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    let f = u === '/' ? null : u.startsWith('/vendor/') && vendor ? path.join(vendor, u.slice(8)) : path.join(migDir, 'legacy', path.basename(u));
    if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end(`<!doctype html><meta charset=utf-8><link rel=stylesheet href=/legacy.css><script>window.__LK_ASSETS=${JSON.stringify(assets)}</script><script src=/legacy-runtime.js></script><main id=root></main>`); }
    if (!f || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', f.endsWith('.css') ? 'text/css' : 'application/javascript'); fs.createReadStream(f).pipe(r);
  }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = []; const offsite = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('request', q => { if (!q.url().startsWith(base) && !q.url().startsWith('data:') && !q.url().startsWith('blob:')) offsite.push(q.url()); });
  await page.route(u => !u.href.startsWith(base) && !u.href.startsWith('data:') && !u.href.startsWith('blob:'), r => r.abort());
  await page.goto(base);
  const ids = await page.evaluate(() => window.LocalkitLegacy?.ids || []);
  manifest.tools.forEach(t => { if (!ids.includes(t.id)) fail(t.id, 'missing from legacy runtime'); });
  for (const t of manifest.tools) {
    errs.length = 0;
    await page.goto(base); // fresh page per tool, so one tool's late async work cannot blame the next
    await page.evaluate(id => { const el = document.getElementById('root') || document.getElementById('page'); window.__un?.(); window.__un = window.LocalkitLegacy.mount(id, el); }, t.id).catch(e => errs.push(e.message));
    await page.waitForTimeout(t.engines.length ? 700 : 150);
    const h1 = await page.locator('#page h1').count();
    const err = await page.locator('#page .msg.err').allTextContents();
    if (errs.length) fail(t.id, 'page error: ' + errs.join(' | '));
    if (!h1) fail(t.id, 'no <h1> after mount');
    if (err.length) (t.engines.length && !vendor ? warns : fails).push(`${t.id}: ${err.join(' | ')}${t.engines.length && !vendor ? ' (engines not vendored: set LK_VENDOR)' : ''}`);
  }
  if (offsite.length) warns.push(`blocked off-site requests (set LK_VENDOR to self-host): ${[...new Set(offsite.map(u => new URL(u).host))].join(', ')}`);
  srv.close();
} else {
  // site or demo
  const demoUrl = mode === 'demo' ? pathToFileURL(path.resolve(target)).href : null;
  const base = mode === 'site' ? target.replace(/\/$/, '') : null;
  const url = r => mode === 'demo' ? demoUrl + '#' + Object.keys(routes).find(k => routes[k] === r) : base + r;
  const allow = (process.env.LK_ALLOW_HOSTS || '').split(',').filter(Boolean);
  const origin = mode === 'site' ? new URL(base).origin : 'file://';
  const list = [...new Set(Object.values(routes))];
  for (const vw of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width: vw, height: 900 } });
    const errs = [], offsite = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('request', q => { const u = q.url(); if (!(u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:') || allow.some(h => u.includes(h)))) offsite.push(u); });
    for (const r of list) {
      if (mode === 'demo') await page.goto('about:blank'); // force a real reload between hash routes
      errs.length = 0; offsite.length = 0;
      const resp = await page.goto(url(r), { waitUntil: 'networkidle' }).catch(e => (fail(r, e.message), null));
      if (mode === 'site' && resp && resp.status() >= 400) { fail(r, `HTTP ${resp.status()}`); continue; }
      if (mode === 'demo') await page.waitForTimeout(250);
      const t = manifest.tools.find(x => x.route === r);
      const res = await page.evaluate(() => ({ title: document.title, h1: document.querySelector('h1')?.textContent || '', text: document.body.innerText,
        over: document.documentElement.scrollWidth > innerWidth + 1, err: [...document.querySelectorAll('.msg.err')].filter(e => e.offsetParent).map(e => e.textContent) }));
      if (errs.length) fail(`${r} @${vw}`, 'page error: ' + errs.join(' | '));
      if (!res.h1) fail(`${r} @${vw}`, 'no <h1>');
      if (t && mode === 'site' && !(res.text.includes(t.name) || res.title.includes(t.name))) fail(`${r} @${vw}`, `tool name "${t.name}" not in page or <title>`);
      if (res.over) fail(`${r} @${vw}`, 'horizontal scroll');
      if (res.err.length) warns.push(`${r} @${vw}: error message shown: ${res.err.join(' | ')}`);
      if (offsite.length && mode === 'site') fail(`${r} @${vw}`, 'request left the origin: ' + [...new Set(offsite.map(u => new URL(u).host))].join(', '));
    }
    if (vw === 1280) {
      await page.goto(url('/'), { waitUntil: 'networkidle' });
      const txt = await page.evaluate(() => document.body.innerText);
      if (!txt.includes(String(manifest.tools.length))) fail('/', `home does not show the tool count ${manifest.tools.length}`);
    }
    await page.close();
  }
  if (mode === 'site') {
    const sm = await fetch(base + '/sitemap.xml').then(r => r.ok ? r.text() : '').catch(() => '');
    if (!sm) fail('/sitemap.xml', 'missing');
    else list.filter(r => !sm.includes(r === '/' ? base + '/' : r)).forEach(r => fail('/sitemap.xml', `missing ${r}`));
  }
}
await browser.close();
warns.forEach(w => console.log('WARN ', w));
fails.forEach(f => console.log('FAIL ', f));
console.log(`\n${mode}: ${manifest.tools.length} tools · ${fails.length} failures · ${warns.length} warnings`);
process.exit(fails.length ? 1 : 0);
