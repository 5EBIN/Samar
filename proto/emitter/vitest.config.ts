import path from 'node:path';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: { alias: [{ find: '@', replacement: path.resolve(import.meta.dirname, '../..') }] },
  publicDir: false,
  test: { root: path.resolve(import.meta.dirname, '../..'), include: ['proto/emitter/*.sheet.ts'], environment: 'node', reporters: ['default'] },
});
