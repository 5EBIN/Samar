#!/usr/bin/env node
// Keeps the two legacy-phase security exceptions closed now that legacy/ is gone (M3, 2026-12-12):
// the Trusted Types default policy writes no HTML, and the CSP has no style-src 'unsafe-inline'.
// Fails on any of these in the app's source, and (with a build folder) in the HTML it serves:
//   htmlWrites    innerHTML/outerHTML assignments, insertAdjacentHTML, or dangerouslySetInnerHTML outside components/SafeHtml.tsx
//   inlineStyles  style="..." in markup strings, element.style.cssText, setAttribute('style', ...), a JSX style={...} prop,
//                 and in served HTML any style attribute or <style> element
//   node scripts/html-style-check.mjs [out]
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const SOURCE_DIRS = ['app', 'components', 'core', 'tools', 'engines', 'lib', 'sw', 'public'];
// The one place HTML enters the page (as TrustedHTML from DOMPurify).
export const HTML_WRITER = 'components/SafeHtml.tsx';

export const PATTERNS = {
  htmlWrites: /\.(?:inner|outer)HTML\s*\+?=(?!=)|\.insertAdjacentHTML\s*\(|dangerouslySetInnerHTML/g,
  inlineStyles: /\bstyle\s*=\s*\\?["'`]|\.style\.cssText\s*=|setAttribute\(\s*["'`]style["'`]|\bstyle=\{/g,
};

export function count(text) {
  return Object.fromEntries(Object.entries(PATTERNS).map(([k, re]) => [k, (text.match(re) ?? []).length]));
}

const walk = d => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]) : [];

/** Every hit in the app's source, as "file: kind". */
export function scanSource(base = root) {
  const hits = [];
  for (const dir of SOURCE_DIRS) {
    for (const f of walk(path.join(base, dir)).filter(f => /\.(m?js|tsx?|jsx)$/.test(f))) {
      const rel = path.relative(base, f).split(path.sep).join('/');
      const c = count(fs.readFileSync(f, 'utf8'));
      if (rel === HTML_WRITER) c.htmlWrites -= 1;
      for (const [k, n] of Object.entries(c)) if (n > 0) hits.push(`${rel}: ${n} ${k}`);
    }
  }
  return hits;
}

/** Style attributes and <style> elements in served HTML. */
export function scanHtml(text) {
  return (text.match(/<[a-z][^>]*\sstyle\s*=|<style[\s>]/gi) ?? []).length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const hits = scanSource();
  const out = process.argv[2];
  if (out) for (const f of walk(path.resolve(out)).filter(f => f.endsWith('.html'))) {
    const n = scanHtml(fs.readFileSync(f, 'utf8'));
    if (n) hits.push(`${path.relative(out, f)}: ${n} inline styles in served HTML`);
  }
  if (hits.length) { console.log('FAIL html-style-check:\n  ' + hits.join('\n  ')); process.exit(1); }
  console.log(`html-style-check: no raw HTML writes or inline styles${out ? ` (source and ${out}/)` : ' (source)'}`);
}
