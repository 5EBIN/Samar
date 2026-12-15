import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { exportDoc } from '../../engines/sitegen/gen';
import { generate } from '../../tools/uigen/tool';
import { CAFE, CLINIC } from '../fixtures/uigen-full-briefs';

// Quality gate 1 (Sebin, 2026-12-14): axe-core, pinned and unmodified, finds 0 serious or critical violations on
// every page in the sitemap (every tool page included) and on 4 exported generator pages (clinic and café, 2 each).
// axe is injected only in the test browser; CSP is bypassed for the injection alone, the page is not changed.
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const routes = [...readFileSync(path.resolve('out/sitemap.xml'), 'utf8').matchAll(/<loc>[a-z]+:\/\/[^/]+([^<]*)<\/loc>/g)]
  .map(m => m[1] || '/').concat(['/settings', '/offline']);

test.use({ bypassCSP: true });

type V = { id: string; impact: string; nodes: number; target: string };
const runAxe = async (page: Page): Promise<V[]> => {
  await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } })
      .axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target.join(' ') ?? '' }));
  });
};
const bad = (vs: V[]) => vs.filter(v => v.impact === 'serious' || v.impact === 'critical');

for (const mode of ['day', 'night'] as const) for (const w of [1280, 390]) {
  test(`axe: 0 serious or critical violations on every site page, ${mode} mode, ${w} px (${routes.length} routes)`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (mode === 'night') await page.addInitScript(() => localStorage.setItem('mode', '"night"'));
    await page.setViewportSize({ width: w, height: 900 });
    const found: string[] = []; let minor = 0;
    for (const r of routes) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
      const vs = await runAxe(page);
      minor += vs.length - bad(vs).length;
      found.push(...bad(vs).map(v => `${r}: ${v.impact} ${v.id} ×${v.nodes} (${v.target})`));
    }
    console.log(`axe ${mode} ${w}: ${routes.length} routes, ${found.length} serious/critical, ${minor} moderate/minor`);
    expect(found).toEqual([]);
  });
}

test('axe: 0 serious or critical violations on 4 exported generator pages (clinic and café, 2 each, 390 and 1280 px)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const found: string[] = [];
  for (const [name, b] of [['clinic', CLINIC], ['cafe', CAFE]] as const) {
    const g = generate(b.opts, b.extra);
    for (const [i, r] of g.results.slice(0, 2).entries()) for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.setContent(exportDoc(g.content, r.page));
      found.push(...bad(await runAxe(page)).map(v => `${name} #${i + 1} ${w}: ${v.impact} ${v.id} ×${v.nodes} (${v.target})`));
    }
  }
  expect(found).toEqual([]);
});
