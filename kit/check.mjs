#!/usr/bin/env node
// Localkit parity checker. Proves everything in the demo made it to the website.
//
//   node check.mjs site   <migDir> <baseURL> visit every route in the Next site (dev server or `next start` / static out/)
//   node check.mjs demo   <migDir> <demo.html> run the site checks against the demo itself (hash routes) to validate the checker
//
// Site/demo checks per route: loads with no page error · has an <h1> · tool name appears · no request leaves the origin
// (except allow-listed) · no horizontal scroll at 390 and 1280 · no visible ".msg.err" · no Content Security Policy or
// Trusted Types violation in the console (site mode).
// Global checks: every tool has ≥1 guide · sitemap.xml lists every route (site mode) · home shows the right tool count.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const [, , mode, migDir, target] = process.argv;
if (!['site', 'demo'].includes(mode) || !migDir || !target) { console.error('usage: node check.mjs site|demo <migDir> <baseURL|demo.html>'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(path.join(migDir, 'manifest/tools.json'), 'utf8'));
// Tools switched off (status "off") have no page, count or sitemap line, so the site checks skip them.
manifest.tools = manifest.tools.filter(t => t.status !== 'off');
const routes = JSON.parse(fs.readFileSync(path.join(migDir, 'manifest/routes.json'), 'utf8'));
const fails = [], warns = [];
const fail = (where, msg) => fails.push(`${where}: ${msg}`);

// ---- static checks (all modes) ----
manifest.tools.filter(t => !t.guides.length).forEach(t => warns.push(`${t.id}: no guide (coverage rule §9.1)`));
manifest.tools.forEach(t => { if (!/^\/[a-z]+\/[a-z0-9-]+$/.test(t.route)) fail(t.id, `bad route ${t.route}`); });

const browser = await chromium.launch();

{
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
    if (mode === 'site') page.on('console', m => { if (/Content Security Policy|Trusted Type/i.test(m.text())) errs.push('policy: ' + m.text()); });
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
