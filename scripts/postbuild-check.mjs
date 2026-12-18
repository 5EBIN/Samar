#!/usr/bin/env node
// Checks the built site (out/) before anything ships. Fails on:
//  - executable inline <script> in any page (the CSP allows only 'self' scripts)
//  - eval, new Function or a string timer anywhere in served JavaScript (Next chunks, moved inline scripts, vendor, sw)
//  - any third-party host (CDN, fonts, analytics) referenced by served files, except the allow-list below
//  - a vendor file whose sha256 differs from vendor.lock.json
//   node scripts/postbuild-check.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'out'));
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const rel = f => '/' + path.relative(out, f).split(path.sep).join('/');

export const DYNAMIC_CODE = [/\beval\s*\(/, /\bnew\s+Function\s*\(/, /\bset(?:Timeout|Interval)\s*\(\s*["'`]/];
export const THIRD_PARTY = /https?:\/\/(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|esm\.sh|fonts\.googleapis\.com|fonts\.gstatic\.com|[a-z0-9.-]*google-analytics\.com|[a-z0-9.-]*googletagmanager\.com|[a-z0-9.-]*hf\.co|huggingface\.co|[a-z0-9.-]*r2\.dev|plausible\.io|[a-z0-9.-]*segment\.(?:io|com)|[a-z0-9.-]*sentry\.io)/gi;
// Runtime allow-list for other hosts: none (Sebin, 2026-12-11). Only the site's own host may appear in src/href/fetch/import.
export const THIRD_PARTY_ALLOW = {};
// Inline scripts allowed in pages, by sha256 of their text. Empty: every executable script is a same-origin file.
/** @type {Set<string>} */
export const INLINE_SCRIPT_HASHES = new Set([]);

const ABS = String.raw`(?:https?:)?\/\/([a-z0-9.-]+(?::\d+)?)`;
// Attributes that make the browser fetch or navigate.
const HTML_URL_ATTR = new RegExp(String.raw`\s(?:src|href|srcset|action|formaction|poster|data|xlink:href|background|ping|manifest)\s*=\s*["']?\s*` + ABS, 'gi');
// The same inside JavaScript: fetch/import/worker/script loads, DOM src/href writes, and markup strings with src/href.
const JS_URL = [
  new RegExp(String.raw`\b(?:fetch|import|importScripts|navigator\.sendBeacon)\s*\(\s*["'\x60]` + ABS, 'gi'),
  new RegExp(String.raw`\bfrom\s*["']` + ABS, 'gi'),
  new RegExp(String.raw`\bnew\s+(?:Shared)?Worker\s*\(\s*["'\x60]` + ABS, 'gi'),
  new RegExp(String.raw`\.(?:src|href|action|srcset)\s*=\s*["'\x60]` + ABS, 'gi'),
  new RegExp(String.raw`\b(?:src|href|srcset|action)\s*=\s*\\?["']` + ABS, 'gi'),
  new RegExp(String.raw`\bopen\s*\(\s*["'](?:GET|POST|PUT)["']\s*,\s*["']` + ABS, 'gi'),
];
// Lower-case url( only, so JavaScript's new URL("https://a") is not read as CSS.
const CSS_URL = new RegExp(String.raw`(?:url\(\s*["']?|@import\s+["'])` + ABS.replace('[a-z0-9.-]', '[A-Za-z0-9.-]'), 'g');
export function siteHost() {
  try { return new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:4173').host; } catch { return 'localhost:4173'; }
}
/** Hosts other than the site's own that a served file would fetch from or link to. */
export function foreignHosts(r, text, own = siteHost()) {
  const res = [];
  const add = re => { for (const m of text.matchAll(re)) if (m[1].toLowerCase() !== own) res.push(m[1].toLowerCase()); };
  if (r.endsWith('.html')) add(HTML_URL_ATTR);
  if (/\.m?js$/.test(r) && !r.startsWith('/vendor/pdfjs-dist/')) JS_URL.forEach(add);
  if (r.endsWith('.css') || r.endsWith('.html') || /\.m?js$/.test(r)) add(CSS_URL);
  return [...new Set(res)];
}
/** Every getDocument call outside pdf.js itself must force isEvalSupported:false (or go through the shim's merged params). */
/**
 * getDocument(x) where x was built just before as Object.assign(..., {isEvalSupported:false, enableScripting:false}),
 * with the flags as the last argument (the engines/pdfjs openPdf pattern, also when minified).
 */
function builtSafely(text, at, arg) {
  const id = arg.match(/^([A-Za-z_$][\w$]*)\s*\)/)?.[1];
  if (!id) return false;
  const before = text.slice(Math.max(0, at - 800), at);
  const esc = id.replace(/\$/g, '\\$');
  const assigns = [...before.matchAll(new RegExp(`(?:^|[^\\w$.])${esc}\\s*=\\s*([^;]*)`, 'g'))];
  const last = assigns.at(-1)?.[1] ?? '';
  return /^Object\.assign\(/.test(last) && /,\s*\{\s*isEvalSupported\s*:\s*(?:false|!1)\s*,\s*enableScripting\s*:\s*(?:false|!1)\s*\}\s*\)/.test(last);
}

export function unsafePdfCalls(r, text) {
  if (r.startsWith('/vendor/pdfjs-dist/')) return [];
  const bad = [];
  if (/isEvalSupported\s*:\s*(?:!0|true|1\b)/.test(text)) bad.push('isEvalSupported set to true');
  for (const m of text.matchAll(/\bgetDocument\s*\(/g)) {
    const arg = text.slice(m.index + m[0].length, m.index + m[0].length + 300);
    if (!/^params\b/.test(arg) && !/isEvalSupported\s*:\s*(?:false|!1)/.test(arg.split(')')[0] ?? '') && !builtSafely(text, m.index, arg)) bad.push('getDocument without isEvalSupported:false');
  }
  return bad;
}

/** A test build may turn a hidden feature on (NEXT_PUBLIC_LK_PREVIEW_FLAGS); a production build never does. */
export function previewProblems(env) {
  const on = (env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').trim();
  if (!on) return [];
  const prod = env.VERCEL_ENV === 'production' || /^https:\/\/(samar|localkit)\.orchideai\.com\/?$/.test(env.NEXT_PUBLIC_SITE_URL ?? '');
  return prod ? [`preview flags on in a production build (NEXT_PUBLIC_LK_PREVIEW_FLAGS=${on}): hidden features would be public`] : [];
}

export function scan(files, read) {
  const problems = [];
  for (const f of files) {
    const r = rel(f);
    const text = read(f);
    if (r.endsWith('.html')) for (const m of text.matchAll(/<script(?![^>]*\bsrc\s*=)(?![^>]*application\/(?:ld\+)?json)[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (!m[1].trim()) continue;
      const h = crypto.createHash('sha256').update(m[1]).digest('base64');
      if (!INLINE_SCRIPT_HASHES.has(h)) problems.push(`${r}: inline script sha256-${h} not in the allowed list`);
    }
    if (/\.m?js$/.test(r)) for (const p of unsafePdfCalls(r, text)) problems.push(`${r}: ${p}`);
    if (/\.(m?js)$/.test(r)) for (const re of DYNAMIC_CODE) if (re.test(text)) problems.push(`${r}: dynamic code ${re}`);
    // One line per file: known tracker/CDN names anywhere in the text, plus any other host in a fetch, load or link.
    const hosts = new Set(foreignHosts(r, text));
    if (/\.(m?js|html|css|json|txt|webmanifest|xml)$/.test(r)) {
      const hits = text.match(THIRD_PARTY) ?? [];
      if (hits.length && hits.length !== (THIRD_PARTY_ALLOW[r] ?? 0)) hits.forEach(h => hosts.add(h.replace(/^https?:\/\//, '').toLowerCase()));
    }
    // Vercel's Toolbar is injected at build time when it is on in the project's settings (Sebin, 2026-12-15): the same
    // failure as any other host, with a message that says what to switch off.
    const live = [...hosts].filter(x => x === 'vercel.live' || x.endsWith('.vercel.live'));
    if (live.length) { problems.push(`${r}: Vercel Toolbar injected — disable it in project settings (URL to ${live.join(', ')})`); live.forEach(x => hosts.delete(x)); }
    if (hosts.size) problems.push(`${r}: URL to another host ${[...hosts].join(', ')}`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = walk(out);
  const problems = scan(files, f => fs.readFileSync(f, 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'vendor.lock.json'), 'utf8'));
  const entries = Object.entries(lock.files ?? lock);
  for (const [p, h] of entries) {
    const f = path.join(out, p);
    if (!fs.existsSync(f)) { problems.push(`${p}: missing from the build`); continue; }
    if (crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') !== h) problems.push(`${p}: sha256 differs from vendor.lock.json`);
  }
  const extra = files.map(rel).filter(r => r.startsWith('/vendor/') && !(lock.files ?? lock)[r]);
  extra.forEach(r => problems.push(`${r}: not in vendor.lock.json`));
  problems.push(...previewProblems(process.env));
  problems.forEach(p => console.log('FAIL', p));
  console.log(`postbuild: ${files.length} files checked, ${entries.length} vendor hashes, ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
