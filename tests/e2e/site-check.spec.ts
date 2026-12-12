import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';

// The kit's parity checker must pass in a real browser (Sebin: a jsdom shim is not acceptable). Its legacy mode went
// with the legacy bridge (M3); site mode now also fails on any CSP or Trusted Types violation in the console.
test('kit check.mjs site passes in Chromium', async ({ baseURL }) => {
  test.setTimeout(15 * 60_000);
  execFileSync('node', ['kit/check.mjs', 'site', '.', baseURL!], { stdio: 'inherit' });
});
