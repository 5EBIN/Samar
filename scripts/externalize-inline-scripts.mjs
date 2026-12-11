#!/usr/bin/env node
// Post-build step for the static export. The CSP allows scripts only from 'self' (no inline scripts, no hashes),
// but Next writes small inline <script> blocks (RSC payload pushes, the Turbopack chunk list) into every page.
// This moves each one, in place, into /_inline/<sha256-16>.js so it still runs in the same order, and moves the
// three boot scripts (DOMPurify, Trusted Types policy, day/night mode) to the top of <head> so they run first.
//   node scripts/externalize-inline-scripts.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const out = path.resolve(process.argv[2] || 'out');
const inlineDir = path.join(out, '_inline');
fs.mkdirSync(inlineDir, { recursive: true });

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
// Data blocks (JSON, ld+json) are not executed, so CSP does not apply to them; leave them inline.
const DATA_TYPE = /\btype\s*=\s*["']?application\/(?:ld\+)?json/i;
const INLINE = /<script(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi;
const BOOT = /<script\b[^>]*\bdata-lk-boot="(\d)"[^>]*><\/script>/g;

export function transform(html, write) {
  let moved = 0;
  html = html.replace(INLINE, (all, attrs, body) => {
    if (DATA_TYPE.test(attrs) || !body.trim()) return all;
    const h = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
    write(h, body);
    moved++;
    return `<script${attrs} src="/_inline/${h}.js"></script>`;
  });
  const boot = [...html.matchAll(BOOT)].sort((a, b) => Number(a[1]) - Number(b[1])).map(m => m[0]);
  if (boot.length) {
    html = html.replace(BOOT, '');
    const at = html.search(/<meta charSet="utf-8"\/>/i);
    if (at < 0) throw new Error('externalize: no <meta charSet> to anchor the boot scripts');
    const end = at + '<meta charSet="utf-8"/>'.length;
    html = html.slice(0, end) + boot.join('') + html.slice(end);
  }
  return { html, moved };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let files = 0, total = 0;
  const written = new Set();
  for (const f of walk(out).filter(f => f.endsWith('.html'))) {
    const { html, moved } = transform(fs.readFileSync(f, 'utf8'), (h, body) => {
      if (written.has(h)) return;
      fs.writeFileSync(path.join(inlineDir, `${h}.js`), body);
      written.add(h);
    });
    if (/<script(?![^>]*\bsrc\s*=)(?![^>]*application\/(?:ld\+)?json)[^>]*>\s*\S/i.test(html)) throw new Error(`externalize: inline script left in ${f}`);
    fs.writeFileSync(f, html);
    files++; total += moved;
  }
  console.log(`externalize: ${total} inline scripts moved to ${written.size} files across ${files} pages`);
}
