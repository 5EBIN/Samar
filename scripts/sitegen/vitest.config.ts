// Runs the offline trainers (scripts/sitegen/*.train.ts) with the app's path alias. Not part of the test suites.
import path from 'node:path';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: { alias: [{ find: '@', replacement: path.resolve(import.meta.dirname, '../..') }] },
  publicDir: false,
  test: { root: path.resolve(import.meta.dirname, '../..'), include: ['scripts/sitegen/rows.train.ts', 'scripts/sitegen/blink-lite.train.ts'], environment: 'node', reporters: ['default'], testTimeout: 1_800_000 },
});
