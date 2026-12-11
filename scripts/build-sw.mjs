#!/usr/bin/env node
// Bundles sw/sw.ts with Rolldown, then injects the precache manifest of the static export (Serwist).
//   node scripts/build-sw.mjs [outDir]
import path from 'node:path';
import { build } from 'rolldown';
import { injectManifest } from '@serwist/build';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'out'));
const tmp = path.join(root, '.generated/sw.bundle.js');

await build({ input: path.join(root, 'sw/sw.ts'), platform: 'browser', output: { file: tmp, format: 'iife', minify: true }, logLevel: 'warn' });
const { count, size, warnings } = await injectManifest({
  swSrc: tmp,
  swDest: path.join(out, 'sw.js'),
  globDirectory: out,
  globPatterns: ['**/*.{html,txt,js,mjs,css,woff2,woff,svg,json,wasm,webmanifest,bcmap,pfb,ttf,icc}'],
  globIgnores: ['sw.js', 'models/**', 'vendor/tesseract.js/**', 'vendor/tesseract.js-core/**', 'vendor/onnxruntime-web/**', 'licenses/*.txt'], // the meaning model, OCR and the Phase 4 runtime load only when used, then the runtime cache keeps them
  maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
  dontCacheBustURLsMatching: /^(?:_next\/static|_inline|vendor\/[^/]+\/\d)/,
});
warnings.forEach(w => console.warn('sw:', w));
console.log(`sw: precaches ${count} files (${(size / 1048576).toFixed(1)} MB)`);
