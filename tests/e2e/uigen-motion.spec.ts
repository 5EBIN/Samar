import { expect, test } from '@playwright/test';
import { exportDoc } from '../../engines/sitegen/gen';
import { ENTRANCE_MS } from '../../engines/sitegen/motion';
import { FAMILY_IDS } from '../../engines/sitegen/recipes';
import { DEFAULTS, generate } from '../../tools/uigen/tool';

// The motion layer (Sebin, 2026-12-13, group 6), run for real in the browser on exported pages: no overflow while
// it moves, everything fully shown within the entrance time, nothing moving under prefers-reduced-motion.
const docs = FAMILY_IDS.map(f => {
  const g = generate({ ...DEFAULTS, type: 'salon', style: f, area: 'Jumeirah', items: 'Cut | 180\nColour | 300 | two hours', hours: 'Tue–Sat: 9–7', phone: '+971 4 555 0100' });
  return { f, doc: exportDoc(g.content, g.results[0]!.page) };
});

for (const w of [390, 1280]) {
  test(`Generator motion at ${w}px: every family stays inside the page while moving, and is fully shown within ${ENTRANCE_MS} ms`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const { f, doc } of docs) {
      await page.setContent(doc);
      expect(await page.evaluate(() => document.getAnimations().length), f).toBeGreaterThan(0);
      for (const t of [0, 60, 150, 300, 500]) {
        const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        expect(o.sw, `${f} at ${t} ms`).toBeLessThanOrEqual(o.cw);
        await page.waitForTimeout(t ? 100 : 50);
      }
      await page.waitForTimeout(ENTRANCE_MS);
      const faint = await page.evaluate(() => [...document.querySelectorAll('.pg *')].filter(e => {
        const s = getComputedStyle(e);
        return +s.opacity < 0.999 || s.clipPath !== 'none' || /blur/.test(s.filter);
      }).map(e => e.tagName + '.' + e.className));
      expect(faint, f).toEqual([]);
      expect(await page.evaluate(() => /<script/i.test(document.documentElement.outerHTML)), f).toBe(false);
    }
  });
}

test('Generator motion: nothing moves under prefers-reduced-motion, and the page is fully shown at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const { f, doc } of docs) {
    await page.setContent(doc);
    expect(await page.evaluate(() => document.getAnimations().length), f).toBe(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('.pg *')].every(e => +getComputedStyle(e).opacity === 1)), f).toBe(true);
  }
});

test('Generator motion in the tool: the preview moves, the six thumbnails stay still', async ({ page }) => {
  await page.goto('/featured/landing-page-generator');
  await expect(page.locator('.ugt')).toHaveCount(6);
  await page.locator('#ugy').selectOption('bold');
  const counts = await page.evaluate(() => ({
    preview: document.querySelector('.ugpv')!.shadowRoot!.getAnimations().length,
    thumbs: [...document.querySelectorAll('.ugs')].map(el => el.shadowRoot!.getAnimations().length),
  }));
  expect(counts.preview).toBeGreaterThan(0);
  expect(counts.thumbs).toEqual([0, 0, 0, 0, 0, 0]);
});
