import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(import.meta.dirname) },
      // The browser loads pdf.js from /vendor; in Node the same version comes from its Node build.
      { find: /^\/vendor\/pdfjs-dist\/6\.5\.438\/pdf\.min\.mjs$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
      // Same for tesseract.js: the browser loads the patched ESM build from /vendor; Node uses the package's Node build.
      // jSquash glue (group 10): the browser loads it from /vendor; in Node the same files come from the packages. Unit tests
      // stand in for the encoders, so these are only resolved, never run.
      { find: /^\/vendor\/@jsquash\/jpeg\/1\.6\.0\/(.+)$/, replacement: '@jsquash/jpeg/codec/enc/$1' },
      { find: /^\/vendor\/@jsquash\/webp\/1\.5\.0\/(.+)$/, replacement: '@jsquash/webp/codec/enc/$1' },
      { find: /^\/vendor\/@jsquash\/avif\/2\.1\.1\/(.+)$/, replacement: '@jsquash/avif/codec/enc/$1' },
      { find: /^\/vendor\/@jsquash\/oxipng\/2\.3\.0\/(.+)$/, replacement: '@jsquash/oxipng/codec/pkg/$1' },
      // onnxruntime-web (group 11, background remover): the browser loads the CPU build from /vendor; Node uses the package.
      { find: /^\/vendor\/onnxruntime-web\/1\.31\.1\/ort\.wasm\.min\.mjs$/, replacement: 'onnxruntime-web' },
      { find: /^\/vendor\/tesseract\.js\/7\.0\.0\/tesseract\.esm\.min\.js$/, replacement: 'tesseract.js' },
    ],
  },
  publicDir: false,
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/security/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    reporters: ['default', ['json', { outputFile: 'test-results/vitest.json' }]],
  },
});
