#!/usr/bin/env node
// Bundles sw/sw.ts with Rolldown, then injects the precache manifest of the static export (Serwist).
//   node scripts/build-sw.mjs [outDir]
import path from 'node:path';
import { build } from 'rolldown';
import { injectManifest } from '@serwist/build';
import { shellFiles } from './sw-shell.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'out'));
const tmp = path.join(root, '.generated/sw.bundle.js');

await build({ input: path.join(root, 'sw/sw.ts'), platform: 'browser', output: { file: tmp, format: 'iife', minify: true }, logLevel: 'warn' });
const { count, size, warnings } = await injectManifest({
  swSrc: tmp,
  swDest: path.join(out, 'sw.js'),
  globDirectory: out,
  // Only the app shell (scripts/sw-shell.mjs); pages, engines and models are cached on first use (sw/rules.ts).
  globPatterns: shellFiles(out).map(f => f.replace(/[[\]{}()*?!+@]/g, '\\$&')),
  // The allow-list above already leaves these out; the ignores keep them out if it ever widens.
  globIgnores: ['sw.js', 'models/**', 'vendor/onnxruntime-web/**', 'vendor/transformers/**'],
  maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
  dontCacheBustURLsMatching: /^(?:_next\/static|_inline|vendor\/[^/]+\/\d)/,
});
warnings.forEach(w => console.warn('sw:', w));
console.log(`sw: precaches ${count} files (${(size / 1048576).toFixed(1)} MB)`);
