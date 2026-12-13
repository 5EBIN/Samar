// Runs the contact-sheet dump (scripts/sheet/dump.sheet.ts) with the app's path alias. Not part of the test suites.
import path from 'node:path';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: { alias: [{ find: '@', replacement: path.resolve(import.meta.dirname, '../..') }] },
  publicDir: false,
  test: { root: path.resolve(import.meta.dirname, '../..'), include: ['scripts/sheet/*.sheet.ts'], environment: 'node', reporters: ['default'] },
});
