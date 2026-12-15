// Correctness suite (group 10/11 part 5): every tool against a reference (Node built-ins, RFC/NIST vectors, devDependency
// reference libraries or committed expected outputs). Run with: npx vitest run -c tests/correctness/vitest.config.ts
// Each file records its rows in docs/quality/correctness/<area>.json; scripts/quality/correctness-table.mjs makes the table.
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../vitest.config.ts';

export default mergeConfig(base, defineConfig({
  test: {
    include: ['tests/correctness/**/*.test.ts'],
    testTimeout: 300_000,
    reporters: ['default'],
  },
}));
