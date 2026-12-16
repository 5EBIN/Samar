#!/usr/bin/env node
// Bundles sw/sw.ts with Rolldown, then injects the precache manifest of the static export (Serwist).
//   node scripts/build-sw.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'rolldown';
import { injectManifest } from '@serwist/build';
import { readBuildId } from './build-id.mjs';
import { shellFiles } from './sw-shell.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'out'));
const tmp = path.join(root, '.generated/sw.bundle.js');

const id = readBuildId();
await build({ input: path.join(root, 'sw/sw.ts'), platform: 'browser', output: { file: tmp, format: 'iife', minify: true }, logLevel: 'warn' });
// The build id goes into the service worker (its caches are named for it) and into /version.json, which an open tab
// reads to tell that a newer build was deployed (core/update.ts).
const bundled = fs.readFileSync(tmp, 'utf8');
if (!bundled.includes('__LK_BUILD__')) throw new Error('sw: build id placeholder not found');
fs.writeFileSync(tmp, bundled.replaceAll('__LK_BUILD__', id));
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ build: id }) + '\n');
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
console.log(`sw: build ${id}, precaches ${count} files (${(size / 1048576).toFixed(1)} MB)`);
