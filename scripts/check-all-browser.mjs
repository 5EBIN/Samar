// Runs every Playwright project. The browser project needs Chromium; if it is not installed,
// say so plainly and exit non-zero, so check:all never reports a pass it did not run.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

execFileSync('npx', ['playwright', 'test', '--project=api'], { stdio: 'inherit' });
if (!fs.existsSync(chromium.executablePath())) {
  console.error('\nChromium is not installed, so the browser checks did NOT run. See SKIPPED-CHECKS.md.');
  process.exit(2);
}
execFileSync('npx', ['playwright', 'test', '--project=chromium'], { stdio: 'inherit' });
