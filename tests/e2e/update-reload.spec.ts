import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Update reload (Sebin 12-16), with two real builds: a tab is opened on build A, then build B is "deployed" (the test
// server's folder is switched from A to B, as Vercel switches the production deployment).
//   - an idle tab reloads itself onto B, once, and the older build's caches are gone;
//   - a tab holding a file shows the banner, keeps the file, starts no new job, and reloads only when Reload is clicked.
// Needs the two builds, made with scripts/update-e2e-builds.sh: LK_UPDATE_A and LK_UPDATE_B name their out/ folders.
const A = process.env.LK_UPDATE_A, B = process.env.LK_UPDATE_B;
const PORT = 4191, BASE = `http://127.0.0.1:${PORT}`, LINK = path.resolve('test-results/update-serve');
const MSG = 'Localkit was updated — reload to keep using it';

test.describe.configure({ mode: 'serial' });
test.skip(!A || !B, 'needs two builds: run scripts/update-e2e-builds.sh');
test.use({ serviceWorkers: 'allow', baseURL: BASE });

const build = (dir: string) => (JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')) as { build: string }).build;
function deploy(dir: string) { fs.rmSync(LINK, { force: true }); fs.symlinkSync(path.resolve(dir), LINK, 'dir'); }
let server: ChildProcess;
test.beforeAll(async () => {
  fs.mkdirSync(path.dirname(LINK), { recursive: true });
  deploy(A!);
  server = spawn(process.execPath, ['scripts/serve-with-headers.mjs', LINK, String(PORT)], { stdio: 'ignore' });
  await expect.poll(async () => (await fetch(BASE + '/version.json').catch(() => null))?.ok ?? false, { timeout: 15_000 }).toBe(true);
});
test.afterAll(() => { server?.kill(); fs.rmSync(LINK, { force: true }); });
test.beforeEach(() => deploy(A!));

/** Opens a page on build A and waits until the service worker controls it and the page has hydrated. */
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20_000 }).catch(async () => { await page.reload(); });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-lk-build', build(A!));
}
/** What the tab would do on its own when it becomes visible again. */
const lookAgain = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

test('an idle tab on build A reloads itself onto build B, once, and A\'s caches are gone', async ({ page }) => {
  const a = build(A!), b = build(B!);
  await open(page, '/pdf/merge-pdf');
  await page.goto('/guides'); // fill the pages and code caches of build A
  await expect(page.locator('html')).toHaveAttribute('data-lk-build', a);
  expect((await cacheNames(page)).some(n => n.endsWith(`-${a}`))).toBe(true);
  let loads = 0; page.on('load', () => loads++);
  deploy(B!);
  await lookAgain(page);
  await expect(page.locator('html')).toHaveAttribute('data-lk-build', b, { timeout: 20_000 });
  await expect(page.getByText(MSG)).toHaveCount(0);
  const names = await cacheNames(page);
  expect(names.filter(n => /^lk-(pages|static)-/.test(n) && !n.endsWith(`-${b}`))).toEqual([]);
  // No loop: looking again on B changes nothing.
  await lookAgain(page); await page.waitForTimeout(1500);
  expect(loads).toBe(1);
});

test('a tab holding a file shows the banner, keeps the file, starts no new job, and reloads on click', async ({ page }) => {
  const a = build(A!), b = build(B!);
  await open(page, '/pdf/merge-pdf');
  const input = page.locator('input[type=file]').first();
  await page.waitForFunction(() => { const i = document.querySelector('input[type=file]'); return !!i && Object.keys(i).some(k => k.startsWith('__reactProps')); });
  await input.setInputFiles({ name: 'kept.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await expect(page.getByText('kept.pdf')).toBeVisible();
  let loads = 0; page.on('load', () => loads++);
  deploy(B!);
  await lookAgain(page);
  await expect(page.getByRole('status').filter({ hasText: MSG })).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: 'test-results/update-banner.png' });
  await page.waitForTimeout(1500);
  expect(loads).toBe(0);
  await expect(page.locator('html')).toHaveAttribute('data-lk-build', a);
  await expect(page.getByText('kept.pdf')).toBeVisible();
  // A new job does not start on build A's code: Merge says to reload, and nothing is saved.
  await input.setInputFiles({ name: 'second.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  let downloads = 0; page.on('download', () => downloads++);
  await page.getByRole('button', { name: 'Merge and save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: MSG })).toBeVisible();
  expect(downloads).toBe(0);
  await expect(page.getByText('kept.pdf')).toBeVisible();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-lk-build', b, { timeout: 20_000 });
  await expect(page.getByText(MSG)).toHaveCount(0);
});

// Sebin 12-17: after Reload the banner came back as soon as a tool ran. The service worker handed the engine worker
// its script from the cache with the URL of its first fetch, whose #params named build A's chunks, so the worker
// started on A's code and the build check failed on B every time.
test('after the reload, a tool\'s worker runs on build B and the banner stays away', async ({ page }) => {
  test.setTimeout(240_000);
  const b = build(B!);
  await open(page, '/pdf/ocr-image-or-scan-to-text');
  const input = () => page.locator('input[type=file]').first();
  await input().setInputFiles('tests/fixtures/ocr/english.png');
  await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
  deploy(B!);
  await lookAgain(page);
  await expect(page.getByRole('status').filter({ hasText: MSG })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-lk-build', b, { timeout: 20_000 });
  await input().setInputFiles('tests/fixtures/ocr/english.png');
  await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
  await expect(page.getByText(MSG)).toHaveCount(0);
});
