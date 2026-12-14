// Runs the OCR retrieval evaluation (scripts/ocr-eval/retrieval.eval.ts) with the app's path alias. Not part of the test suites.
import path from 'node:path';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(import.meta.dirname, '../..') },
      { find: /^\/vendor\/pdfjs-dist\/6\.5\.438\/pdf\.min\.mjs$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
      { find: /^\/vendor\/tesseract\.js\/7\.0\.0\/tesseract\.esm\.min\.js$/, replacement: 'tesseract.js' },
    ],
  },
  publicDir: false,
  test: { root: path.resolve(import.meta.dirname, '../..'), include: ['scripts/ocr-eval/*.eval.ts'], environment: 'node', reporters: ['default'], testTimeout: 3_600_000 },
});
