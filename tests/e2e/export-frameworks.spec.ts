// Website maker React and Vue exports (round 12, part 2). For the clinic and café sites:
// - the source projects (Vite) build, and the built pages draw the same DOM and the same pixels as the HTML export, at
//   390 and 1280 px;
// - the ready-to-deploy folders draw the same DOM and pixels too, from a static host and from a local folder (file://),
//   asking nothing from any other address;
// - text that looks like code stays text; the zips are the same bytes when made twice.
// The projects are written by scripts/sheet/frameworks.sheet.ts (fonts from node_modules, runtimes from public/vendor).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'test-results/fw');
const HOST = 'http://fw.test';
const KINDS = ['react-src/dist', 'react-ready', 'vue-src/dist', 'vue-ready'] as const;
type Man = Record<'clinic' | 'cafe' | 'inject', { pages: string[]; zips: Record<string, [string, string]> }>;
let man: Man;

test.describe.configure({ mode: 'serial' });
test.use({ reducedMotion: 'reduce' });

test.beforeAll(async () => {
  test.setTimeout(600_000);
  execFileSync('npx', ['vitest', 'run', '-c', 'scripts/sheet/vitest.config.ts', 'scripts/sheet/frameworks.sheet.ts', '-t', 'framework'],
    { cwd: ROOT, env: { ...process.env, FW_OUT: OUT }, stdio: 'pipe' });
  man = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8'));
  for (const site of Object.keys(man)) for (const fw of ['react', 'vue']) {
    const dir = path.join(OUT, site, `${fw}-src`);
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    execFileSync('npx', ['vite', 'build', '--logLevel', 'error'], { cwd: dir, stdio: 'pipe' });
  }
});

/** Serves test-results/fw as a static host at http://fw.test; any other request is refused and recorded. */
async function host(page: Page): Promise<string[]> {
  const other: string[] = [];
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.protocol === 'file:') return route.continue();
    if (u.origin !== HOST) { other.push(u.href); return route.abort(); }
    const f = path.join(OUT, decodeURIComponent(u.pathname));
    if (!f.startsWith(OUT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ path: f });
  });
  return other;
}
/** The page's elements and text as a string: attributes sorted, adjacent text joined (React writes each field as its
 * own text node), starting at the page's root (body for HTML, #root for React and Vue). */
async function dom(page: Page): Promise<string> {
  return page.evaluate(() => {
    const top = document.getElementById('root') ?? document.body;
    const c = top.cloneNode(true) as HTMLElement;
    c.normalize();
    const ser = (n: Node): string => {
      if (n.nodeType === 3) return JSON.stringify(n.nodeValue);
      if (n.nodeType !== 1) return '';
      const e = n as Element, a = [...e.attributes].map(x => `${x.name}=${JSON.stringify(x.value)}`).sort().join(' ');
      return `<${e.localName}${a ? ' ' + a : ''}>${[...e.childNodes].map(ser).join('')}</${e.localName}>`;
    };
    return [...c.childNodes].map(ser).join('');
  });
}
async function open(page: Page, url: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(url);
  await page.waitForFunction(() => document.body.children.length > 0 && (!document.getElementById('root') || document.getElementById('root')!.children.length > 0));
  await page.evaluate(() => document.fonts.ready);
}

for (const site of ['clinic', 'cafe'] as const) {
  test(`${site}: React and Vue, source and ready to deploy, draw the HTML export's DOM and pixels at 390 and 1280`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const other = await host(page);
    let compared = 0;
    for (const slug of man[site].pages) for (const width of [390, 1280]) {
      await open(page, `${HOST}/${site}/html/${slug}.html`, width);
      const want = await dom(page), shot = await page.screenshot({ fullPage: true });
      expect(want.length).toBeGreaterThan(500);
      for (const k of KINDS) {
        await open(page, `${HOST}/${site}/${k}/${slug}.html`, width);
        expect(await dom(page), `${k} ${slug} ${width}`).toBe(want);
        expect((await page.screenshot({ fullPage: true })).equals(shot), `${k} ${slug} ${width}: pixels`).toBe(true);
        compared++;
      }
    }
    expect(compared).toBe(man[site].pages.length * 2 * KINDS.length);
    expect(other).toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`${site}: ready to deploy works from a local folder`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await host(page); // only to compare with the HTML export; file:// requests do not go through it
    for (const fw of ['react', 'vue']) for (const slug of man[site].pages) {
      await open(page, `${HOST}/${site}/html/${slug}.html`, 1280);
      const want = await dom(page);
      await open(page, 'file://' + path.join(OUT, site, `${fw}-ready`, `${slug}.html`), 1280);
      expect(await dom(page), `${fw} ${slug} file://`).toBe(want);
    }
    expect(errors).toEqual([]);
  });

  test(`${site}: every zip is the same bytes when made twice`, () => {
    for (const [k, [a, b]] of Object.entries(man[site].zips)) expect(a, k).toBe(b);
    expect(Object.keys(man[site].zips).sort()).toEqual(['react-ready', 'react-src', 'vue-ready', 'vue-src']);
  });
}

test('text that looks like code stays text in all four exports', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', d => { dialogs.push(d.message()); void d.dismiss(); });
  await host(page);
  const strings = ['<img src=x onerror=alert(1)>', '{{ constructor.constructor("alert(1)")() }}', '${alert(1)}', '</script><script>alert(1)</script>'];
  for (const k of ['html', ...KINDS]) {
    await open(page, `${HOST}/inject/${k}/index.html`, 1280);
    const text = await page.evaluate(() => document.body.innerText);
    for (const s of strings) expect(text, `${k}: ${s}`).toContain(s);
    expect(await page.locator('img[onerror], script:not([src]):not([type="application/ld+json"])').count(), k).toBe(0);
  }
  expect(dialogs).toEqual([]);
});
