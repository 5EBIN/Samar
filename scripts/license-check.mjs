#!/usr/bin/env node
// Licence check against Sebin's allow-list (MIT, Apache-2.0, BSD, ISC, OFL, CC0) for every installed package.
// SPDX "A OR B" passes if any side is allowed, "A AND B" only if every side is. Anything else must be listed
// in EXCEPTIONS below with a reason; the report at the M1 checkpoint asks Sebin to confirm each one.
//   node scripts/license-check.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const ALLOWED = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'OFL-1.1', 'CC0-1.0']);

// Not shipped to visitors, or awaiting Sebin's decision. Name pattern -> reason.
export const EXCEPTIONS = [
  [/^@img\/sharp-/, 'LGPL-3.0 native image library, optional dependency of next; unused (static export, images unoptimized) and never shipped'],
  [/^lightningcss(?:-|$)/, 'MPL-2.0 CSS compiler used by Tailwind at build time; not shipped'],
  [/^caniuse-lite$/, 'CC-BY-4.0 browser-support data read by browserslist at build time; not shipped'],
  [/^(?:@isaacs\/nonrecursive-glob-match|glob|graceful-fs|lru-cache|minimatch|minipass|path-scurry)$/, 'BlueOak-1.0.0 (permissive) build and test tooling; not shipped'],
  [/^pako$/, 'MIT AND Zlib: ships inside pdf-lib. Zlib is permissive but not on the allow-list; needs Sebin\'s OK'],
];

export function allowedExpr(expr) {
  const e = expr.trim().replace(/^\((.*)\)$/, '$1');
  if (/ OR /.test(e)) return e.split(/ OR /).some(allowedExpr);
  if (/ AND /.test(e)) return e.split(/ AND /).every(allowedExpr);
  return ALLOWED.has(e.replace(/[()]/g, '').trim());
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const fails = [], excepted = new Map();
  let n = 0;
  for (const [k, v] of Object.entries(lock.packages)) {
    if (!k) continue;
    const name = k.replace(/^.*node_modules\//, '');
    const pj = path.join(root, k, 'package.json');
    const installed = fs.existsSync(pj);
    if (!installed && v.optional) continue; // optional platform binary not on this machine
    const p = installed ? JSON.parse(fs.readFileSync(pj, 'utf8')) : {};
    const lic = v.license || (typeof p.license === 'string' ? p.license : p.license?.type) || 'UNKNOWN';
    n++;
    if (allowedExpr(lic)) continue;
    const ex = EXCEPTIONS.find(([re]) => re.test(name));
    if (ex) excepted.set(name, `${lic}: ${ex[1]}`); else fails.push(`${name}@${v.version}: ${lic}`);
  }
  for (const [k, why] of excepted) console.log('EXCEPTION', k, '-', why);
  fails.forEach(f => console.log('FAIL', f));
  console.log(`licences: ${n} packages, ${excepted.size} listed exceptions, ${fails.length} failures`);
  process.exit(fails.length ? 1 : 0);
}
