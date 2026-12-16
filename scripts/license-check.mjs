#!/usr/bin/env node
// Licence check against Sebin's allow-list (MIT, Apache-2.0, BSD, ISC, OFL, CC0) for every installed package.
// SPDX "A OR B" passes if any side is allowed, "A AND B" only if every side is. Anything else must be listed
// in EXCEPTIONS below with a reason; the report at the M1 checkpoint asks Sebin to confirm each one.
//   node scripts/license-check.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const ALLOWED = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'OFL-1.1', 'CC0-1.0', 'Zlib']);

// Not shipped to visitors, or awaiting Sebin's decision. Name pattern -> reason.
export const EXCEPTIONS = [
  [/^@img\/sharp-/, 'LGPL-3.0 native image library, optional dependency of next; unused (static export, images unoptimized) and never shipped'],
  [/^axe-core$/, 'MPL-2.0 accessibility checker, devDependency pinned at 4.14.1, used unmodified in browser tests only; never shipped (Sebin 2026-12-14)'],
  [/^lightningcss(?:-|$)/, 'MPL-2.0 CSS compiler used by Tailwind at build time; not shipped'],
  [/^commonmark-spec$/, 'CC-BY-SA-4.0 CommonMark spec and examples, devDependency pinned at 0.31.2, read by tests/correctness/markdown.test.ts at test time only; never imported by app code, never in the build (Sebin, round 13 answer 4)'],
  [/^caniuse-lite$/, 'CC-BY-4.0 browser-support data read by browserslist at build time; not shipped'],
  [/^(?:@isaacs\/nonrecursive-glob-match|glob|graceful-fs|lru-cache|minimatch|minipass|path-scurry)$/, 'BlueOak-1.0.0 (permissive) build and test tooling; not shipped'],
];

// Not npm packages, so not checked above: code compiled into files we serve. Sebin accepted each on 2026-12-11; the
// texts and sources are in licenses/third-party (NOTICE and /licenses carry them).
export const ACCEPTED_BUNDLED = [
  ['tesseract.js-core 7.0.0', 'bundles Tesseract (Apache-2.0), Leptonica (BSD-2-Clause style), libjpeg (IJG), libpng (libpng), zlib (Zlib), libtiff (libtiff), giflib (MIT), libwebp (BSD-3-Clause) and OpenLibm (MIT/BSD/ISC; its LGPL test files are not built in)'],
  ['onnxruntime-web 1.31.1', 'MIT (package ships no LICENSE; text copied from the repository at v1.31.1, with its ThirdPartyNotices). Sebin 2026-12-11: Mbed TLS taken under Apache-2.0; Eigen accepted under MPL-2.0, unmodified by us, with its text and a link to the exact source; Intel MKL must be absent (a string scan of all four 1.31.1 .wasm files finds no MKL, libiomp or Intel strings). Before either Phase 4 tool is enabled, the components compiled in are confirmed and /licenses lists only those. Dev-only until then'],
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
  for (const [k, why] of ACCEPTED_BUNDLED) console.log('BUNDLED', k, '-', why);
  fails.forEach(f => console.log('FAIL', f));
  console.log(`licences: ${n} packages, ${excepted.size} listed exceptions, ${fails.length} failures`);
  process.exit(fails.length ? 1 : 0);
}
