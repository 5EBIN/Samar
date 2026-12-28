#!/usr/bin/env node
// Quality gate 2 (Sebin, 2026-12-14): byte budgets per route, from the build output. For every HTML page in out/,
// sums the bytes the page asks for on load, in four kinds: JS (script src and script preloads), CSS (stylesheets),
// fonts (font files the page's stylesheets declare, plus font preloads) and images (img src, icons and images the
// stylesheets use). Each kind has a fixed limit per route in budgets/bytes.json, set at current size + 10%.
//   node scripts/byte-budget.mjs out           check, exit 1 if any route is over or missing
//   node scripts/byte-budget.mjs out --write   set the limits again from this build (record why in DECISIONS.md)
//   node scripts/byte-budget.mjs out --add-new  add limits for new routes only, keeping every existing limit (record why)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const out = path.resolve(process.argv[2] || 'out');
const write = process.argv.includes('--write'), addNew = process.argv.includes('--add-new');
const file = path.resolve(import.meta.dirname, '../budgets/bytes.json');
const KINDS = ['js', 'css', 'fonts', 'images'];

// "onUse": JavaScript a tool loads only when a feature is used (the Website maker's React/Vue export, round 12 part 2),
// measured and checked by that tool's browser test; kept as is here.
// Files the host serves on our origin that are not in out/ (Vercel's analytics script, 2026-12-15). Each has a recorded
// size in budgets/bytes.json "external", counted in every route that loads it; anything else missing from out/ fails.
const budgetFile = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const external = budgetFile.external ?? {};
const size = new Map();
const bytes = url => {
  const clean = decodeURI(url.split(/[?#]/)[0]);
  const p = path.join(out, clean);
  if (!size.has(p)) size.set(p, fs.existsSync(p) ? fs.statSync(p).size : external[clean]?.bytes ?? null);
  return size.get(p);
};
const cssRefs = new Map();
const urlsIn = cssUrl => {
  if (!cssRefs.has(cssUrl)) {
    const p = path.join(out, cssUrl);
    const css = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    const refs = [...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map(m => m[2]).filter(u => !u.startsWith('data:'))
      .map(u => (u.startsWith('/') ? u : path.posix.join(path.posix.dirname(cssUrl), u)));
    cssRefs.set(cssUrl, refs);
  }
  return cssRefs.get(cssUrl);
};
const FONT = /\.(woff2?|ttf|otf)$/i, IMG = /\.(png|jpe?g|webp|avif|gif|svg|ico)$/i;

const routes = {};
// Search Console's site-verification file (Sebin, 2026-12-28) is a one-line text file named .html, not a page.
const SITE_PROOF = /^google[0-9a-f]{16}\.html$/;
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!['_next', 'vendor', 'models', '_inline'].includes(e.name)) walk(p); } else if (e.name.endsWith('.html') && !SITE_PROOF.test(e.name)) measure(p); } };
function measure(p) {
  const html = fs.readFileSync(p, 'utf8');
  const route = '/' + path.relative(out, p).replace(/\\/g, '/').replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '');
  const sets = { js: new Set(), css: new Set(), fonts: new Set(), images: new Set() };
  for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) sets.js.add(m[1]);
  for (const m of html.matchAll(/<link\b[^>]*>/g)) {
    const tag = m[0], href = /\bhref="([^"]+)"/.exec(tag)?.[1];
    if (!href || /^https?:/.test(href)) continue;
    if (/rel="stylesheet"/.test(tag)) sets.css.add(href);
    else if (/rel="preload"/.test(tag) && /as="script"/.test(tag)) sets.js.add(href);
    else if (/rel="preload"/.test(tag) && /as="font"/.test(tag)) sets.fonts.add(href);
    else if (/rel="(?:icon|apple-touch-icon)"/.test(tag)) sets.images.add(href);
  }
  for (const m of html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) if (m[1].startsWith('/')) sets.images.add(m[1]);
  for (const c of sets.css) for (const u of urlsIn(c)) { if (FONT.test(u)) sets.fonts.add(u); else if (IMG.test(u)) sets.images.add(u); }
  const row = {}, missing = [];
  for (const k of KINDS) row[k] = [...sets[k]].reduce((a, u) => { const b = bytes(u); if (b == null) missing.push(u); return a + (b ?? 0); }, 0);
  row.html = fs.statSync(p).size;
  row.gzipJs = [...sets.js].reduce((a, u) => { const f = path.join(out, u.split(/[?#]/)[0]); return a + (fs.existsSync(f) ? zlib.gzipSync(fs.readFileSync(f)).length : external[decodeURI(u.split(/[?#]/)[0])]?.gzip ?? 0); }, 0);
  if (missing.length) row.missing = missing;
  routes[route] = row;
}
walk(out);

const names = Object.keys(routes).sort();
if (write) {
  const limits = Object.fromEntries(names.map(r => [r, Object.fromEntries(KINDS.map(k => [k, Math.ceil(routes[r][k] * 1.1)]))]));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ note: 'Per-route byte limits: size at the time of writing + 10%. Written by scripts/byte-budget.mjs --write; see docs/DECISIONS.md.', written: new Date().toISOString().slice(0, 10), ...(budgetFile.external ? { external: budgetFile.external } : {}), limits, ...(budgetFile.onUse ? { onUse: budgetFile.onUse } : {}) }, null, 1) + '\n');
  const tot = k => names.reduce((a, r) => a + routes[r][k], 0);
  console.log(`byte-budget: wrote limits for ${names.length} routes (avg JS ${Math.round(tot('js') / names.length / 1024)} KB, CSS ${Math.round(tot('css') / names.length / 1024)} KB, fonts ${Math.round(tot('fonts') / names.length / 1024)} KB, images ${Math.round(tot('images') / names.length / 1024)} KB)`);
  process.exit(0);
}
const budget = budgetFile, { limits } = budget;
if (addNew) {
  const added = names.filter(r => !limits[r]);
  for (const r of added) limits[r] = Object.fromEntries(KINDS.map(k => [k, Math.ceil(routes[r][k] * 1.1)]));
  fs.writeFileSync(file, JSON.stringify({ ...budget, limits }, null, 1) + '\n');
  for (const r of added) console.log(`byte-budget: added ${r}`, JSON.stringify(limits[r]));
  process.exit(0);
}
const fails = [];
for (const r of names) {
  if (routes[r].missing) fails.push(`${r}: referenced files missing from out/: ${routes[r].missing.join(', ')}`);
  const l = limits[r];
  if (!l) { fails.push(`${r}: no budget (new route? run with --write and record it)`); continue; }
  for (const k of KINDS) if (routes[r][k] > l[k]) fails.push(`${r}: ${k} ${routes[r][k]} B > limit ${l[k]} B`);
}
// A tool behind a feature flag that is off in this build has no page (lib/flags.ts), so its recorded budget waits for
// the flag; with the flag on (manifest or NEXT_PUBLIC_LK_PREVIEW_FLAGS) the route must be built and within its limits.
const root = path.resolve(import.meta.dirname, '..');
const flagsOn = new Set([...Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'manifest/flags.json'), 'utf8'))).filter(([k, v]) => k !== 'note' && v === true).map(([k]) => k),
  ...(process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').map(x => x.trim()).filter(Boolean)]);
const toolRoute = id => JSON.parse(fs.readFileSync(path.join(root, 'manifest/tools.json'), 'utf8')).tools.find(t => t.id === id)?.route;
const FLAG_ROUTES = { sitemaker: toolRoute('sitemaker'), slides: toolRoute('slides') }; // lib/flags.ts FLAG_TOOLS
const waiting = new Set(Object.entries(FLAG_ROUTES).filter(([f]) => !flagsOn.has(f)).map(([, r]) => r));
for (const r of Object.keys(limits)) if (!routes[r] && !waiting.has(r)) fails.push(`${r}: in the budget but not built`);
if (fails.length) { console.error('byte-budget: FAIL\n  ' + fails.join('\n  ')); process.exit(1); }
const worst = KINDS.map(k => { const r = names.reduce((a, b) => (routes[b][k] / (limits[b][k] || 1) > routes[a][k] / (limits[a][k] || 1) ? b : a)); return `${k} ${Math.round(100 * routes[r][k] / (limits[r][k] || 1))}% (${r})`; });
console.log(`byte-budget: ${names.length} routes within limits; fullest: ${worst.join(', ')}`);
