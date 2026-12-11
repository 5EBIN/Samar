#!/usr/bin/env node
// Ratchet for the two temporary security exceptions of the legacy phase (approved by Sebin, 2026-12-11):
// the Trusted Types default policy (HTML writes) and style-src 'unsafe-inline' (inline styles).
// Counts both in legacy/ and fails if either number goes up. Lower the baseline as tools are ported:
//   node scripts/legacy-ratchet.mjs            check against scripts/legacy-ratchet.json
//   node scripts/legacy-ratchet.mjs --lower    write the new, lower counts (refuses to raise them)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const baselinePath = path.join(root, 'scripts/legacy-ratchet.json');

export const PATTERNS = {
  // innerHTML/outerHTML assignments (=, +=) and insertAdjacentHTML calls
  htmlWrites: /\.(?:inner|outer)HTML\s*\+?=(?!=)|\.insertAdjacentHTML\s*\(/g,
  // style="..." in markup strings, element.style.cssText and setAttribute('style', ...)
  inlineStyles: /\bstyle\s*=\s*\\?["'`]|\.style\.cssText\s*=|setAttribute\(\s*["'`]style["'`]/g,
};

export function count(text) {
  return Object.fromEntries(Object.entries(PATTERNS).map(([k, re]) => [k, (text.match(re) ?? []).length]));
}

export function countDir(dir) {
  const total = { htmlWrites: 0, inlineStyles: 0 };
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(dir).filter(f => /\.(m?js|tsx?|jsx)$/.test(f))) {
    const c = count(fs.readFileSync(f, 'utf8'));
    total.htmlWrites += c.htmlWrites; total.inlineStyles += c.inlineStyles;
  }
  return total;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const legacyDir = path.join(root, 'legacy');
  const now = fs.existsSync(legacyDir) ? countDir(legacyDir) : { htmlWrites: 0, inlineStyles: 0 };
  const base = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const up = Object.keys(now).filter(k => now[k] > base[k]);
  if (process.argv.includes('--lower')) {
    if (up.length) { console.log(`ratchet: refusing to raise ${up.join(', ')}`); process.exit(1); }
    fs.writeFileSync(baselinePath, JSON.stringify({ ...base, ...now }, null, 2) + '\n');
    console.log('ratchet: baseline lowered to', now);
    process.exit(0);
  }
  for (const k of Object.keys(now)) console.log(`ratchet: ${k} ${now[k]} (baseline ${base[k]})`);
  if (up.length) { console.log(`FAIL ratchet: ${up.join(', ')} went up. Port the code instead of adding legacy HTML writes or inline styles.`); process.exit(1); }
  if (now.htmlWrites === 0 && now.inlineStyles === 0) console.log('ratchet: both at zero. Remove the Trusted Types default policy and style-src \'unsafe-inline\'.');
}
