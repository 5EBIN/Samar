import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(import.meta.dirname) },
      // The browser loads pdf.js from /vendor; in Node the same version comes from its Node build.
      { find: /^\/vendor\/pdfjs-dist\/6\.5\.438\/pdf\.min\.mjs$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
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
