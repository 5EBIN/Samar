// OCR benchmark through the real page (group 9 part 3). Runs only when OCR_EVAL_DIR points at the set that
// scripts/ocr-eval/render.mjs makes; the normal suite skips it. Writes raw reads to test-results/ocr-eval/, and
// scripts/ocr-eval/score.mjs turns them into docs/ocr-eval/results.{md,json}. No gates on these numbers yet.
//   OCR_EVAL_DIR=/tmp/ocr-eval [OCR_EVAL_CPU=4] npx playwright test tests/e2e/ocr-eval.spec.ts --workers=1
// Chromium's CPU throttling (CDP) reaches only the page's main thread, not workers ("Operation is only supported for
// pages, not workers"), and the OCR runs in a worker. So for the throttled run, put the whole test run in a CPU
// cgroup limited to a quarter of one core and set OCR_EVAL_CGROUP=1 (CDP throttling is then skipped, so the main
// thread isn't slowed twice). Serve the site from outside the cgroup (LK_PORT) so downloads aren't slowed:
//   mkdir -p /sys/fs/cgroup/cpu/lk && echo 25000 > /sys/fs/cgroup/cpu/lk/cpu.cfs_quota_us
//   LK_PORT=4174 OCR_EVAL_CPU=4 OCR_EVAL_CGROUP=1 sh -c 'echo $$ > /sys/fs/cgroup/cpu/lk/cgroup.procs; exec npx playwright test ...'
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const DIR = process.env.OCR_EVAL_DIR;
const CPU = Number(process.env.OCR_EVAL_CPU || 1);
type Item = { id: string; lang: 'eng' | 'ara' | 'hin'; type: string; scan: string; photo: string };
const NAMES = { eng: 'English', ara: 'Arabic', hin: 'Hindi' } as const;

/** Resident memory of this browser's processes in MB (Linux /proc), found by the profile folder in their arguments. */
function rssMB(profile: string) {
  try {
    const out = execSync('ps -eo rss=,args=', { encoding: 'utf8', maxBuffer: 1 << 24 });
    return out.split('\n').filter(l => l.includes(profile)).reduce((s, l) => s + Number(l.trim().split(/\s+/)[0] || 0), 0) / 1024;
  } catch { return 0; }
}

async function pickLang(page: Page, lang: Item['lang']) {
  const chip = (l: Item['lang']) => page.getByRole('button', { name: NAMES[l], exact: true });
  if ((await chip(lang).getAttribute('aria-pressed')) !== 'true') await chip(lang).click();
  for (const l of ['eng', 'ara', 'hin'] as const) if (l !== lang && (await chip(l).getAttribute('aria-pressed')) === 'true') await chip(l).click();
  for (const l of ['eng', 'ara', 'hin'] as const) await expect(chip(l)).toHaveAttribute('aria-pressed', String(l === lang));
}

test.skip(!DIR, 'set OCR_EVAL_DIR to run the OCR benchmark');

test('OCR benchmark through the page', async ({ browser }) => {
  test.setTimeout(3 * 3600_000);
  const man = JSON.parse(fs.readFileSync(path.join(DIR!, 'manifest.json'), 'utf8')) as { pages: Item[] };
  let items = man.pages.flatMap(p => (['scan', 'photo'] as const).map(kind => ({ ...p, kind, file: path.join(DIR!, p[kind]) })));
  if (CPU > 1) { // Throttled: a fixed subset, 2 of each English page type and kind, 5 Arabic and 5 Hindi.
    const seen = new Map<string, number>();
    items = items.filter(i => { const k = i.lang === 'eng' ? `${i.type}-${i.kind}` : i.lang; const n = seen.get(k) ?? 0; const cap = i.lang === 'eng' ? 1 : 5; if (n >= cap) return false; seen.set(k, n + 1); return true; });
  }
  const rows: unknown[] = [], first: unknown[] = [];
  for (const lang of ['eng', 'ara', 'hin'] as const) {
    // A fresh profile per language, so the first read shows the real first-run download.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    if (CPU > 1 && !process.env.OCR_EVAL_CGROUP) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    const bytes: Record<string, number> = {};
    page.on('requestfinished', async rq => {
      const u = new URL(rq.url());
      if (!/\/vendor\/tesseract|\/models\/v1\/tesseract\//.test(u.pathname)) return;
      const s = await rq.sizes().catch(() => null);
      if (s) bytes[u.pathname] = (bytes[u.pathname] ?? 0) + s.responseBodySize + s.responseHeadersSize;
    });
    await page.goto('/pdf/ocr-image-or-scan-to-text');
    await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 60_000 });
    await pickLang(page, lang);
    const profile = String(execSync('ps -eo args=', { encoding: 'utf8' }).match(/--user-data-dir=(\S+)/)?.[1] ?? 'playwright_chromiumdev_profile');
    const base = rssMB(profile);
    let prev = '', n = 0;
    for (const it of items.filter(i => i.lang === lang)) {
      const name = path.basename(it.file);
      let peak = 0;
      const timer = setInterval(() => { peak = Math.max(peak, rssMB(profile)); }, 250);
      const t0 = Date.now();
      await page.locator('input[type=file]').first().setInputFiles(it.file);
      await expect(page.getByText(name, { exact: true })).toBeVisible();
      const again = page.getByRole('button', { name: 'Read again' });
      await expect(async () => {
        await expect(again).toBeVisible({ timeout: 1000 });
        expect(await page.locator('.out').first().innerText()).not.toBe(prev);
      }).toPass({ timeout: CPU > 1 ? 900_000 : 300_000, intervals: [100] });
      const ms = Date.now() - t0;
      clearInterval(timer);
      const text = await page.locator('.out').first().innerText();
      const conf = await page.locator('.stat', { hasText: 'Confidence' }).locator('b').innerText();
      prev = text;
      const row = { id: it.id, kind: it.kind, lang, type: it.type, ms, conf, peakMB: Math.round(Math.max(peak, rssMB(profile))), baseMB: Math.round(base), text };
      rows.push({ ...row, first: n === 0 });
      if (n++ === 0) first.push({ id: it.id, kind: it.kind, lang, ms, downloadBytes: { ...bytes } });
    }
    await ctx.close();
  }
  const out = path.join('test-results', 'ocr-eval');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `raw-cpu${CPU}.json`), JSON.stringify({ cpu: CPU, throttle: CPU > 1 ? (process.env.OCR_EVAL_CGROUP ? 'cgroup: whole browser limited to 1/4 of one core' : 'CDP (main thread only)') : 'none', date: new Date().toISOString(), first, rows }, null, 1));
});
