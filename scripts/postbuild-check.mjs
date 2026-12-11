#!/usr/bin/env node
// Checks the built site (out/) before anything ships. Fails on:
//  - executable inline <script> in any page (the CSP allows only 'self' scripts)
//  - eval, new Function or a string timer anywhere in served JavaScript (Next chunks, moved inline scripts, legacy, vendor, sw)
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
// The landing page generator writes a Google Fonts link into the HTML file the user downloads (their own page, not this site).
// It is never requested by the site; the in-site preview does not use it. Exactly these two strings, only in this file.
export const THIRD_PARTY_ALLOW = { '/legacy/legacy-runtime.js': 2 };

export function scan(files, read) {
  const problems = [];
  for (const f of files) {
    const r = rel(f);
    const text = read(f);
    if (r.endsWith('.html') && /<script(?![^>]*\bsrc\s*=)(?![^>]*application\/(?:ld\+)?json)[^>]*>\s*\S/i.test(text)) problems.push(`${r}: inline script`);
    if (/\.(m?js)$/.test(r)) for (const re of DYNAMIC_CODE) if (re.test(text)) problems.push(`${r}: dynamic code ${re}`);
    if (/\.(m?js|html|css|json|txt|webmanifest|xml)$/.test(r)) {
      const hits = text.match(THIRD_PARTY) ?? [];
      if (hits.length && hits.length !== (THIRD_PARTY_ALLOW[r] ?? 0)) problems.push(`${r}: third-party host ${[...new Set(hits)].join(', ')}`);
    }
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
  problems.forEach(p => console.log('FAIL', p));
  console.log(`postbuild: ${files.length} files checked, ${entries.length} vendor hashes, ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
