import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';

// The kit's own checks must pass in a real browser (Sebin: a jsdom shim is not acceptable for M1).
test('kit check.mjs legacy and site pass in Chromium', async ({ baseURL }) => {
  test.setTimeout(15 * 60_000);
  execFileSync('node', ['kit/check.mjs', 'legacy', '.'], { stdio: 'inherit', env: { ...process.env, LK_VENDOR: 'public/vendor' } });
  execFileSync('node', ['kit/check.mjs', 'site', '.', baseURL!], { stdio: 'inherit' });
});
