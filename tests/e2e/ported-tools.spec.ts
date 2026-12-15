import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { INTEGRITY_FAILED, LOAD_FAILED } from '../../engines/types';

// The tool's own region: the first .page in <main>. The page also has a "Guides for this tool" section (its own h2)
// and Next's route announcer (role=alert, outside <main>), which made unscoped heading/alert locators ambiguous.
const tool = (page: Page) => page.locator('#main > .page:not(.lk-after)');
/** Waits until the tool's UI has hydrated (<html data-tool-ready>) and the first field is visible: a value typed before
 * then is replaced when the page starts, which made two tests flaky (12-14). */
async function ready(page: Page, label: string) {
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await expect(page.getByLabel(label)).toBeVisible();
}

// Ported tools in a real browser (runs in the pre-launch gate; the sandbox has no Chromium).
// Each flow also checks that no request leaves the site's origin.
test.describe('ported tools', () => {
  test('Search your files: keywords, then meaning search with the self-hosted blink-8M model', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const off: string[] = [], models: Promise<{ path: string; range: string | null }>[] = [];
    page.on('request', r => {
      const u = new URL(r.url());
      if (u.origin !== new URL(baseURL!).origin && u.protocol !== 'blob:' && u.protocol !== 'data:') off.push(r.url());
      if (u.pathname.startsWith('/models/')) models.push(r.headerValue('range').then(range => ({ path: u.pathname, range })));
    });
    await page.goto('/featured/search-your-files');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Search your files (local RAG)');
    await expect(page.getByText('[1] help-centre.md · para 1–3')).toBeVisible();
    expect(models).toEqual([]); // the model loads only when asked for

    const q = page.getByRole('textbox', { name: 'Question' });
    await q.fill('can I get a reimbursement');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('No passage shares a word with that question.')).toBeVisible();

    await page.getByRole('checkbox', { name: /Meaning-based search/ }).check();
    await expect(page.getByText('[1] help-centre.md · para 1–3')).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.fl.hit .tag').first()).toHaveText('meaning');

    // Only the two files; the tokenizer once; the weights as distinct byte ranges that cover the file exactly once
    // (the model store downloads files of 30 MB and more in 4 parallel parts: core/model-store.ts).
    const reqs = await Promise.all(models);
    const W = '/models/v1/blink-8M/model.safetensors', T = '/models/v1/blink-8M/tokenizer.json';
    expect([...new Set(reqs.map(r => r.path))].sort()).toEqual([W, T]);
    expect(reqs.filter(r => r.path === T)).toEqual([{ path: T, range: null }]);
    const size = fs.statSync(`out${W}`).size;
    const parts = reqs.filter(r => r.path === W).map(r => {
      const m = /^bytes=(\d+)-(\d+)$/.exec(r.range ?? '');
      expect(m, `range header ${r.range}`).not.toBeNull();
      return [Number(m![1]), Number(m![2])] as const;
    }).sort((a, b) => a[0] - b[0]);
    expect(parts).toHaveLength(4);
    expect(parts[0]![0]).toBe(0);
    for (let i = 1; i < parts.length; i++) expect(parts[i]![0], 'no gap or overlap').toBe(parts[i - 1]![1] + 1);
    expect(parts.at(-1)![1]).toBe(size - 1);

    // The assembled file passed its sha256 check before use: the store caches a file only after the check passes and
    // before handing it to the engine (core/model-store.ts fetchModel), so the cached copy must match the pinned hash.
    const lock = JSON.parse(fs.readFileSync('models.lock.json', 'utf8')) as Record<string, { files: Record<string, string> }>;
    const pinned = lock['blink-8M']!.files;
    const cached = await page.evaluate(async paths => {
      const c = await caches.open('lk-models-v1');
      const out: Record<string, string | null> = {};
      for (const p of paths) {
        const r = await c.match(p);
        out[p] = r ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('') : null;
      }
      return out;
    }, [W, T]);
    expect(cached).toEqual({ [W]: pinned['model.safetensors'], [T]: pinned['tokenizer.json'] });

    await expect(page.locator('.out')).toContainText('Question: can I get a reimbursement');
    expect(off).toEqual([]);
  });

  test('Search your files: a model file that fails its sha256 check is refused, deleted from the cache and never used; a reload downloads it again', async ({ page }) => {
    test.setTimeout(180_000);
    // Flip one byte in the first part of the weights as it arrives.
    const W = '**/models/v1/blink-8M/model.safetensors';
    let parts = 0;
    await page.context().route(W, async route => {
      parts++;
      const res = await route.fetch();
      const body = Buffer.from(await res.body());
      if ((route.request().headers()['range'] ?? 'bytes=0-').startsWith('bytes=0-')) body[100] = body[100]! ^ 0xff;
      await route.fulfill({ response: res, body });
    });
    await page.goto('/featured/search-your-files');
    await page.getByRole('textbox', { name: 'Question' }).fill('can I get a reimbursement');
    await page.getByRole('checkbox', { name: /Meaning-based search/ }).check();
    await expect(tool(page).getByRole('alert')).toHaveText(INTEGRITY_FAILED, { timeout: 90_000 });
    await expect(page.getByRole('checkbox', { name: /Meaning-based search/ })).not.toBeChecked();
    await expect(page.locator('.fl.hit .tag', { hasText: 'meaning' })).toHaveCount(0);
    expect(await page.evaluate(async () => !!(await (await caches.open('lk-models-v1')).match('/models/v1/blink-8M/model.safetensors')))).toBe(false);
    // No automatic retry: one download of 4 parts, then nothing more.
    await page.waitForTimeout(1500);
    expect(parts).toBe(4);
    // Reload with the network fixed: the file is downloaded again, checked and used.
    await page.context().unroute(W);
    await page.reload();
    await page.getByRole('textbox', { name: 'Question' }).fill('can I get a reimbursement');
    await page.getByRole('checkbox', { name: /Meaning-based search/ }).check();
    await expect(page.locator('.fl.hit .tag', { hasText: 'meaning' }).first()).toBeVisible({ timeout: 90_000 });
    expect(await page.evaluate(async () => !!(await (await caches.open('lk-models-v1')).match('/models/v1/blink-8M/model.safetensors')))).toBe(true);
  });

  test('Search your files: a network failure while downloading the model shows the connection message, not the fingerprint one', async ({ page }) => {
    test.setTimeout(120_000);
    await page.context().route('**/models/v1/blink-8M/model.safetensors', route => route.abort('internetdisconnected'));
    await page.goto('/featured/search-your-files');
    await page.getByRole('textbox', { name: 'Question' }).fill('can I get a reimbursement');
    await page.getByRole('checkbox', { name: /Meaning-based search/ }).check();
    await expect(tool(page).getByRole('alert')).toHaveText(LOAD_FAILED, { timeout: 90_000 });
    await expect(page.getByText(INTEGRITY_FAILED)).toHaveCount(0);
    expect(await page.evaluate(async () => !!(await (await caches.open('lk-models-v1')).match('/models/v1/blink-8M/model.safetensors')))).toBe(false);
  });

  test('OCR: language data that fails its sha256 check is refused and not cached; a network failure shows the connection message', async ({ page }) => {
    test.setTimeout(180_000);
    const ENG = '**/models/v1/tesseract/4.0.0_best_int/eng.traineddata';
    await page.context().route(ENG, async route => {
      const res = await route.fetch();
      const body = Buffer.from(await res.body());
      if ((route.request().headers()['range'] ?? 'bytes=0-').startsWith('bytes=0-')) body[1000] = body[1000]! ^ 0xff;
      await route.fulfill({ response: res, body });
    });
    await page.goto('/pdf/ocr-image-or-scan-to-text');
    await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/english.png');
    await expect(tool(page).getByRole('alert')).toHaveText(INTEGRITY_FAILED, { timeout: 120_000 });
    await expect(page.locator('.out')).not.toContainText('INVOICE');
    expect(await page.evaluate(async () => !!(await (await caches.open('lk-models-v1')).match('/models/v1/tesseract/4.0.0_best_int/eng.traineddata')))).toBe(false);

    await page.context().unroute(ENG);
    await page.context().route(ENG, route => route.abort('internetdisconnected'));
    await page.reload();
    await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/english.png');
    await expect(tool(page).getByRole('alert')).toHaveText(LOAD_FAILED, { timeout: 120_000 });
    await expect(page.getByText(INTEGRITY_FAILED)).toHaveCount(0);
  });

  test('Landing page generator: six previews in shadow roots, exports with embedded fonts, PNG, no CSP report', async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const off: string[] = [], csp: string[] = [];
    page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(baseURL!).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); });
    page.on('console', m => { if (/Content Security Policy|TrustedHTML|Trusted Type/i.test(m.text())) csp.push(m.text()); });
    await page.goto('/featured/landing-page-generator');
    // Playwright's locators reach into open shadow roots, so once the six previews mount there are eight h1s;
    // the site's own h1 is the only one with this exact name.
    await expect(page.getByRole('heading', { level: 1, name: 'Landing page generator', exact: true })).toBeVisible();
    await expect(page.locator('.ugt')).toHaveCount(6);
    // The default is the made-up café sample (Sebin, 2026-12-13: samples match the business type; a café's goal is visits;
    // group 3: with Style on "Match the business", a café's recipe picks the Boutique-warm family).
    // Group 9 (Sebin, 12-14): each set of six also has one family outside the type's list (here Bold).
    await expect(page.getByText('Matched mood: warm (hue 40) · style: Boutique-warm, Organic, Playful, Bold · 6 distinct picks')).toBeVisible();
    // The preview is built with DOM calls in a shadow root with an adopted style sheet: no <style>, no style attribute.
    const pv = await page.locator('.ugpv').evaluate(el => ({ sheets: el.shadowRoot!.adoptedStyleSheets.length, styled: el.shadowRoot!.querySelectorAll('style,[style]').length, h1: el.shadowRoot!.querySelector('h1')!.textContent,
      find: el.shadowRoot!.querySelector('.hero .b1')!.getAttribute('href'), visit: !!el.shadowRoot!.querySelector('#visit') }));
    expect(pv).toEqual({ sheets: 2, styled: 0, h1: 'Coffee, fresh bakes and a quiet table', find: '#visit', visit: true });
    await page.getByRole('button', { name: 'Option 3' }).click();
    await page.getByRole('button', { name: 'Phone' }).click();
    await expect(page.locator('.ugpv.phone')).toBeVisible();

    const html = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export HTML' }).click();
    const doc = fs.readFileSync((await (await html).path())!, 'utf8');
    expect(doc).toMatch(/@font-face\{font-family:'DM Sans'[^}]*src:url\(data:font\/woff2;base64,/);
    expect(doc).not.toMatch(/https?:\/\//);

    const png = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PNG' }).click();
    const img = fs.readFileSync((await (await png).path())!);
    expect([...img.subarray(1, 4)].map(c => String.fromCharCode(c)).join('')).toBe('PNG');
    expect(img.readUInt32BE(16)).toBe(1280);
    expect(off).toEqual([]);
    expect(csp).toEqual([]);
  });

  test('Images to PDF: the sample image becomes a one-page PDF', async ({ page }) => {
    await page.goto('/pdf/images-to-pdf');
    await page.getByRole('button', { name: 'Try with a sample image' }).click();
    await expect(page.getByText('1. sample.png')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Create PDF' }).click();
    expect((await dl).suggestedFilename()).toBe('images.pdf');
    await expect(page.getByText(/^1 pages · /)).toBeVisible();
  });

  test('Sign PDF: typed signature shows in the preview and the signed file downloads', async ({ page }) => {
    await page.goto('/pdf/sign-pdf');
    await page.getByRole('button', { name: 'Try a sample PDF' }).click();
    await expect(page.getByText('2 pages · drop another to replace')).toBeVisible();
    await page.getByRole('button', { name: 'Type' }).click();
    await page.getByRole('textbox', { name: 'Your name' }).fill('Sam Lee');
    await page.getByRole('spinbutton', { name: 'Page' }).fill('2');
    await expect(page.locator('canvas.sigpv')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Sign and save' }).click();
    expect((await dl).suggestedFilename()).toBe('Agreement-signed.pdf');
    await expect(page.getByText('Signed page 2.')).toBeVisible();
  });

  test('PDF to text: the sample shows its text as Markdown, and Save .md downloads it', async ({ page }) => {
    await page.goto('/pdf/pdf-to-text-or-markdown');
    await page.getByRole('button', { name: 'Try a sample PDF' }).click();
    await expect(page.locator('.out')).toContainText('## Page 2');
    await expect(page.locator('.out')).toContainText('Lecture notes · page 1');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save .md' }).click();
    expect((await dl).suggestedFilename()).toBe('Lecture notes.md');
    await page.getByRole('button', { name: 'Count tokens' }).click();
    await expect(page).toHaveURL(/\/ai\/token-counter$/);
  });

  test('Redact PDF: the sample letter is marked, flattened, and the salary line is gone from the saved file', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/pdf/redact-pdf');
    await page.getByRole('button', { name: 'Try a sample letter' }).click();
    await expect(page.getByText('Marked 1 match. Check each page.')).toBeVisible();
    await expect(page.getByText('Page 1 of 2')).toBeVisible();
    // draw a second box by hand on page 2
    await page.getByRole('button', { name: 'Next page' }).click();
    const c = page.locator('canvas.rdc'), b = (await c.boundingBox())!;
    await page.mouse.move(b.x + 40, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + 200, b.y + 90); await page.mouse.up();
    await expect(page.locator('.stat').filter({ hasText: 'Pages affected' })).toContainText('2');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Apply redactions and save' }).click();
    const file = await dl;
    expect(file.suggestedFilename()).toBe('offer-letter-sample-redacted.pdf');
    const bytes = fs.readFileSync((await file.path())!);
    const zlib = await import('node:zlib'), raw = bytes.toString('latin1'), parts = [raw];
    for (const m of raw.matchAll(/stream\r?\n/g)) { const st = m.index + m[0].length, en = raw.indexOf('endstream', st); try { parts.push(zlib.inflateSync(bytes.subarray(st, en)).toString('latin1')); } catch { /* not deflated */ } }
    const all = parts.join('').replace(/\s+/g, '').toLowerCase();
    expect(all).not.toContain('salary');
    expect(all).not.toContain(Buffer.from('salary').toString('hex'));
    await expect(page.getByText('Redacted 2 pages.', { exact: false })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Redact PDF: when the PDF engine cannot load, the tool says so instead of failing silently (handoff §22)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/vendor/pdfjs-dist/**', r => r.abort());
    await page.goto('/pdf/redact-pdf');
    await page.getByRole('button', { name: 'Try a sample letter' }).click();
    await expect(tool(page).getByRole('alert')).toHaveText('This tool could not load its engine. Check your connection, then reload the page and try again.');
    await page.unroute('**/vendor/pdfjs-dist/**');
    await page.getByRole('button', { name: 'Try a sample letter' }).click();
    await expect(page.getByText('Marked 1 match. Check each page.')).toBeVisible(); // the next try loads it
    expect(errors).toEqual([]);
  });

  test('NPS calculator: the sample scores -16 with the textbook interval, split by region; CSAT on it warns; a column with no 1–5 values; a clean 1–5 column', async ({ page }) => {
    await page.goto('/research/nps-csat-and-ces-calculator');
    await expect(tool(page).getByRole('heading', { level: 2 })).toHaveText('NPS -16');
    await expect(page.getByText('25 responses')).toBeVisible();
    await expect(page.locator('.stat').filter({ hasText: '95% interval' })).toContainText('-52 to +20');
    await expect(page.locator('tbody tr')).toHaveCount(3);
    // Sebin, 2026-12-13: off-scale values are still skipped (as in the demo), with a warning when most are off-scale.
    const warn = tool(page).locator('.msg.warn');
    await page.getByLabel('Metric').selectOption('csat');
    await expect(tool(page).getByRole('heading', { level: 2 })).toHaveText('CSAT 17%');
    await expect(tool(page).locator('.tag', { hasText: 'responses' })).toHaveText('12 responses · 13 skipped');
    await expect(warn).toHaveText('Most values in this column are outside 1–5. This looks like a 0–10 (NPS) column. 13 skipped');
    // A column with no 1–5 values at all.
    await page.locator('input[type=file]').setInputFiles({ name: 'nps-only.csv', mimeType: 'text/csv', buffer: Buffer.from('score\n8\n9\n10\n0\n') });
    await page.getByLabel('Metric').selectOption('csat');
    await expect(warn).toHaveText('No values between 1 and 5 in “score”. Pick another column or metric.');
    // A clean 1–5 column: no warning.
    await page.locator('input[type=file]').setInputFiles({ name: 'cafe.tsv', mimeType: 'text/tab-separated-values', buffer: Buffer.from('rating\tbranch\n5\tNorth, upper\n4\tSouth\n2\tSouth\n') });
    await page.getByLabel('Metric').selectOption('csat');
    await expect(tool(page).getByRole('heading', { level: 2 })).toHaveText('CSAT 67%');
    // "branch" is not one of the auto-picked split names (region, segment, group, plan, country, city, team; same as
    // the demo), so pick it: the quoted TSV value with a comma must survive into the split table.
    await page.getByLabel('Split by').selectOption({ label: 'branch' });
    await expect(page.locator('tbody')).toContainText('North, upper');
    await expect(warn).toHaveCount(0);
  });

  test('Sample size: 385 at 95% ±5%, and 351 for a population of 4,000', async ({ page }) => {
    await page.goto('/research/sample-size-calculator');
    await expect(page.locator('.stat').filter({ hasText: 'Responses needed' })).toContainText('385');
    await page.getByLabel(/Population size/).fill('4000');
    await expect(page.locator('.stat').filter({ hasText: 'Responses needed' })).toContainText('351');
    await expect(page.locator('.stat').filter({ hasText: 'People to invite' })).toContainText('1,755');
  });
  test('Feedback analyser: the sample with VADER, a fixed label in the export, the meaning check, and Ask with sources', async ({ page }) => {
    await page.goto('/research/feedback-and-review-analyser');
    const stat = (k: string) => page.locator('.stat').filter({ hasText: k });
    await expect(stat('Comments')).toContainText('25');
    await expect(stat('Positive')).toContainText('11');
    await page.getByRole('button', { name: 'App', exact: true }).click();
    await expect(page.locator('.fl.cmt')).toHaveCount(5);
    await page.getByRole('button', { name: 'Theme: app ×' }).click();
    // Row 17 ("Support never answers the phone") is Negative by its complaint phrase since item 3 (2026-12-15), so the
    // hand fix now goes the other way: set it to Unsure and check the count and the export's "changed by hand".
    await expect(page.getByLabel('Label for row 17')).toHaveValue('Negative');
    await expect(stat('Negative')).toContainText('8');
    await page.getByLabel('Label for row 17').selectOption('Unsure');
    await expect(stat('Negative')).toContainText('7');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csv = await (await (await dl).createReadStream()).toArray();
    expect(Buffer.concat(csv).toString()).toContain('17,Dubai,support,Unsure,yes,');
    await page.getByLabel(/Meaning check/).check();
    await expect(stat('Unsure')).toContainText('6', { timeout: 30_000 });
    await expect(page.getByText(/Meaning check: (Positive|Negative|Unsure)/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Negative', exact: true }).click();
    await page.getByRole('button', { name: 'Ask with sources' }).click();
    await expect(page).toHaveURL(/\/featured\/search-your-files/);
    await expect(page.getByText('survey-comments.csv')).toBeVisible();
  });
  test('OCR: nothing loads until a file is read; English, then Arabic, read in the page with self-hosted, locked files only', async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    const off: string[] = [], loaded: string[] = [], errors: string[] = [];
    page.on('request', r => {
      const u = new URL(r.url());
      if (u.origin !== new URL(baseURL!).origin && u.protocol !== 'blob:' && u.protocol !== 'data:') off.push(r.url());
      if (/^\/(?:models\/v1\/tesseract|vendor\/tesseract)/.test(u.pathname)) loaded.push(u.pathname);
    });
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('/pdf/ocr-image-or-scan-to-text');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('OCR: image or scan to text');
    expect(loaded).toEqual([]); // nothing until the first read
    await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/english.png');
    await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
    await expect(page.locator('.stat', { hasText: 'Words' })).not.toContainText('–');
    expect(loaded).toContain('/models/v1/tesseract/4.0.0_best_int/eng.traineddata');
    expect(loaded.some(p => /^\/vendor\/tesseract\.js-core\/7\.0\.0\/tesseract-core-(?:relaxedsimd-|simd-)?lstm\.wasm\.js$/.test(p))).toBe(true);
    expect(loaded).not.toContain('/models/v1/tesseract/4.0.0_best_int/ara.traineddata');
    await page.getByRole('button', { name: 'Arabic' }).click();
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/arabic.png');
    await expect(page.locator('.out')).toContainText('شكرا', { timeout: 120_000 });
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save .txt' }).click();
    expect((await dl).suggestedFilename()).toBe('arabic-text.txt');
    expect(off).toEqual([]);
    expect(errors.filter(e => /Trusted Type|Content Security Policy|Refused/i.test(e))).toEqual([]);
  });
  test('Speech to text is switched off (no page, no nav entry, no search hit); the background remover is on', async ({ page }) => {
    // Sebin, 2026-12-11: off and out of routes, sitemap and nav until the browser gate passes and he enables them.
    // The background remover was switched on with u2netp (Sebin, 2026-12-15 11:38, "Ship it as the default"); speech to text stays off.
    expect((await page.goto('/ai/speech-to-text'))!.status()).toBe(404);
    expect((await page.goto('/image/background-remover'))!.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Background remover');
    await page.goto('/');
    await expect(page.locator('nav a[href="/ai/speech-to-text"]')).toHaveCount(0);
    await expect(page.getByText('Speech to text', { exact: true })).toHaveCount(0);
  });
  test('Image converter: the sample in every format the browser writes, the smallest marked, each savable', async ({ page }) => {
    await page.goto('/image/image-converter');
    // Which formats this browser really writes: encode a canvas and keep a type only if the blob comes back as that type
    // (browsers silently write PNG for a type they can't encode). AVIF depends on the build; the laptop gate checks it
    // separately (tests/gate/avif.spec.ts).
    const writable = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = c.height = 8;
      const names: Record<string, string> = { 'image/webp': 'WebP', 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/avif': 'AVIF' };
      const out: string[] = [];
      for (const t of Object.keys(names)) {
        const b = await new Promise<Blob | null>(ok => c.toBlob(ok, t, 0.8));
        if (b?.type === t) out.push(names[t]!);
      }
      return out;
    });
    expect(writable).toEqual(expect.arrayContaining(['WebP', 'JPEG', 'PNG']));
    // Since group 10, jSquash writes AVIF (and WebP) when the browser can't, so all four rows show in every browser,
    // whatever `writable` says; AVIF in wasm takes a few seconds on a loaded machine.
    await expect(page.locator('tbody tr td:first-child b')).toHaveText(['WebP', 'JPEG', 'PNG', 'AVIF'], { timeout: 30_000 });
    await expect(page.locator('.pill.ok', { hasText: 'Smallest' })).toHaveCount(1);
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save as PNG' }).click();
    expect((await dl).suggestedFilename()).toBe('sample.png');
  });

  test('Resize and crop: 1:1 from the centre at 1080 wide, then 50%', async ({ page }) => {
    await page.goto('/image/resize-and-crop');
    await expect(page.getByLabel('Width')).toHaveValue('1400');
    await page.getByRole('button', { name: '1:1' }).click();
    await expect(page.getByLabel('Height')).toHaveValue('900');
    await page.getByRole('button', { name: '1080 wide' }).click();
    await expect(page.getByLabel('Height')).toHaveValue('1080');
    // Since group 10 a PNG result also goes through OxiPNG (lossless), which takes a few seconds on a loaded machine.
    await expect(page.locator('.tag', { hasText: '1080×1080px' })).toBeVisible({ timeout: 30_000 });
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await dl).suggestedFilename()).toBe('sample-1080x1080.png');
    await page.getByRole('button', { name: '50%' }).click();
    await expect(page.getByLabel('Width')).toHaveValue('450');
  });

  test('Remove EXIF: the sample shows no hidden data and the clean copy saves', async ({ page }) => {
    await page.goto('/image/remove-exif-and-location');
    await expect(page.getByText('No hidden data found.')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save clean copy' }).click();
    expect((await dl).suggestedFilename()).toBe('sample-clean.png');
    await expect(page.getByText('No hidden data found. The copy is clean too.')).toBeVisible();
  });

  test('Blur and redact: the sample screenshot has two preset boxes; a box added by position saves as JPEG', async ({ page }) => {
    await page.goto('/image/blur-and-redact-an-image');
    await expect(page.locator('.stat', { hasText: 'Boxes' })).toContainText('2');
    await page.getByRole('button', { name: 'Blur' }).click();
    await page.getByText('Add a box by position').click();
    await page.getByLabel('Left').fill('140'); await page.getByLabel('Top').fill('390');
    await page.getByLabel('Width').fill('600'); await page.getByLabel('Height').fill('50');
    await page.getByRole('button', { name: 'Add box' }).click();
    await expect(page.locator('.stat', { hasText: 'Boxes' })).toContainText('3');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save JPEG' }).click();
    expect((await dl).suggestedFilename()).toBe('screenshot-sample-redacted.jpg');
    await expect(page.getByText(/use solid boxes for text/)).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.stat', { hasText: 'Boxes' })).toContainText('2');
  });

  test('Prompt library: filter, fill a blank, star, copy and hand the prompt to the token counter', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/ai/prompt-library');
    await expect(page.locator('.pc')).toHaveCount(15);
    await page.getByRole('button', { name: 'Managers' }).click();
    await expect(page.locator('.pc')).toHaveCount(2);
    await page.getByRole('button', { name: 'Managers' }).click();
    await page.getByLabel('Search templates').fill('sql');
    await page.getByRole('button', { name: 'SQL from plain English', exact: true }).click();
    await expect(page.locator('.out mark')).toHaveCount(2);
    await page.getByLabel('question').fill('top 5 customers by revenue');
    await expect(page.locator('.out mark')).toHaveCount(1);
    await page.getByRole('button', { name: 'Star SQL from plain English' }).click();
    await page.reload();
    await page.getByRole('button', { name: '★ Starred' }).click();
    await expect(page.locator('.pc')).toHaveCount(1);
    await page.getByRole('button', { name: 'Copy prompt' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('{{schema}}');
    await page.getByRole('button', { name: 'Count tokens' }).click();
    await expect(page).toHaveURL(/\/ai\/token-counter/);
    await expect(page.getByLabel('Text to count')).toHaveValue(/Given this schema/);
  });

  test('Prompt library: a search that hides the selected template moves the editor; nothing visible clears it and disables Copy', async ({ page }) => {
    await page.goto('/ai/prompt-library');
    const editor = page.getByRole('heading', { level: 2 }).first();
    const first = await editor.textContent();
    await page.getByLabel('Search templates').fill('sql');
    await expect(editor).toHaveText('SQL from plain English');
    await expect(page.locator('.pc.on')).toHaveText(/SQL from plain English/);
    await page.getByLabel('Search templates').fill('zzzz-no-such-template');
    await expect(editor).toHaveText('No template selected');
    await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Count tokens' })).toBeDisabled();
    await expect(page.locator('.out')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(editor).toHaveText(first!);
    await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeEnabled();
  });

  test('Token counter: the sample, then cleared, then code counted as code', async ({ page }) => {
    await page.goto('/ai/token-counter');
    await expect(page.locator('.stat', { hasText: 'Words' })).toContainText('32');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.locator('.stat', { hasText: 'Characters' })).toContainText('0');
    await page.getByLabel('Text to count').fill('function f(a){return a.map(x=>x*2);}');
    await expect(page.locator('.stat', { hasText: 'Tokens (generic estimate)' })).toContainText('(code)');
  });

  test('PII redactor: the sample redacted, a kind switched off, then handed to the token counter', async ({ page }) => {
    await page.goto('/ai/pii-and-secret-redactor');
    const out = page.getByLabel('Redacted text');
    await expect(out).toContainText('[EMAIL_1]');
    await expect(out).toContainText('[CARD_1]');
    await expect(page.locator('.stat', { hasText: 'Hidden characters' })).toContainText('1');
    await page.getByRole('button', { name: 'Emails' }).click();
    await expect(out).toContainText('priya.nair@example.com');
    await page.getByRole('button', { name: 'Count tokens' }).click();
    await expect(page.getByLabel('Text to count')).toHaveValue(/\[CARD_1\]/);
  });

  test('Prompt linter: the sample scores 33 and vague; a better prompt scores higher; the structure copies', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/ai/prompt-linter');
    await expect(page.locator('.big')).toHaveText('33');
    await expect(page.locator('.pill.bad', { hasText: 'Vague' })).toBeVisible();
    await page.getByLabel('Prompt').fill('You are a senior editor. Context: for our customers. Rewrite as 5 bullets, under 80 words. Example: "- Ships in 2 days".');
    await expect(page.locator('.big')).toHaveText('100');
    await page.getByRole('button', { name: 'Copy structure' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Task: You are a senior editor.');
  });
  test('JSON schema to prompt: the sample, a bad edit shows an error, the prompt goes to the token counter', async ({ page }) => {
    await page.goto('/ai/json-schema-to-prompt');
    await expect(page.getByText('Valid schema: 7 fields')).toBeVisible();
    await expect(page.getByLabel('Prompt')).toContainText('- experience[].years: number');
    await page.getByLabel('JSON Schema').fill('{bad');
    await expect(tool(page).getByRole('alert')).toContainText('That is not valid JSON');
    await page.getByLabel('JSON Schema').fill('{"title":"Lead","properties":{"email":{"type":"string"}}}');
    await page.getByRole('button', { name: 'Count tokens' }).click();
    await expect(page.getByLabel('Text to count')).toHaveValue(/ONLY valid JSON for "Lead"/);
  });
  test('ATS checker: the sample scores 70 (73 before the JavaScript-in-Next.js fix, 77 in the demo, before the missing-skill cap); a PDF resume is parsed; the meaning match loads blink-8M; bullets go to the rewrite prompt', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', r => requests.push(new URL(r.url()).pathname));
    await page.goto('/career/ats-and-resume-checker');
    await expect(page.locator('.big')).toHaveText('70');
    await expect(page.locator('.pill', { hasText: 'Partial fit' })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(6);
    expect(requests.some(p => p.includes('/models/'))).toBe(false);
    await page.getByLabel('Job description').fill('Product Engineer\n\nRequirements:\n- Communicate clearly with designers and product stakeholders');
    await page.getByLabel('Resume', { exact: true }).fill('Sam Lee · sam@example.com · 0501234567\n\nSUMMARY\nKnown for clear communication in small teams.\n\nEXPERIENCE\n- Worked closely with UX researchers and the product manager on every release');
    await expect(page.locator('tbody .pill').first()).toHaveText('Partial');
    await page.getByLabel(/Match requirements by meaning too/).check();
    await expect(page.locator('tbody .pill').first()).toHaveText('Strong', { timeout: 30_000 });
    await expect(page.getByText('by meaning', { exact: true })).toBeVisible();
    expect(requests.some(p => p.startsWith('/models/v1/blink-8M/'))).toBe(true);
    await page.locator('input[type=file]').setInputFiles({ name: 'cv.txt', mimeType: 'text/plain', buffer: Buffer.from('Name\tRole') });
    await expect(page.getByText('Tables or tab layouts found')).toBeVisible();
    await page.getByRole('button', { name: 'Rewrite bullets with a prompt' }).click();
    await expect(page).toHaveURL(/\/ai\/prompt-library/);
    await expect(page.getByText('Resume bullet rewrite').first()).toBeVisible();
  });
  test('Excel ↔ CSV: the sample workbook opens as CSV; CSV saves as .xlsx; a worker that cannot load shows a message (handoff §22)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    // Until the flag is cleared, new workers point at a missing chunk (a path the Trusted Types policy allows), as when the engine code fails to download.
    await page.addInitScript(() => {
      const W = window.Worker;
      (window as unknown as { __breakWorker: boolean }).__breakWorker = true;
      window.Worker = class extends W { constructor(u: string | URL, o?: WorkerOptions) { super((window as unknown as { __breakWorker: boolean }).__breakWorker ? '/_next/static/chunks/missing-engine-worker.js' : u, o); } } as typeof Worker;
    });
    await page.goto('/data/excel-csv');
    await expect(tool(page).getByRole('alert')).toHaveText('This tool could not load its engine. Check your connection, then reload the page and try again.');
    await page.evaluate(() => { (window as unknown as { __breakWorker: boolean }).__breakWorker = false; });
    await page.getByRole('button', { name: 'Try a sample workbook' }).click();
    await expect(page.getByText('customers-sample.xlsx: 1 sheet')).toBeVisible(); // the next try loads it
    await expect(page.getByRole('region', { name: 'Sheet Sheet1' })).toContainText('Aisha Rahman');
    await expect(page.getByText('5 rows')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save CSV' }).click();
    expect((await dl).suggestedFilename()).toBe('Sheet1.csv');
    await page.getByRole('button', { name: 'CSV → Excel' }).click();
    await page.getByLabel('CSV', { exact: true }).fill('id,n\n007,2\n008,3');
    await expect(page.locator('.stat', { hasText: 'Rows' })).toContainText('2');
    const dl2 = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save .xlsx' }).click();
    expect((await dl2).suggestedFilename()).toBe('converted.xlsx');
    expect(errors).toEqual([]);
  });
  test('CSV cleaner: the sample loses its blank and duplicate rows; saves CSV and JSON', async ({ page }) => {
    await page.goto('/data/csv-viewer-and-cleaner');
    const table = page.getByRole('region', { name: 'Cleaned table' });
    await expect(table).toContainText('Designer, UX');
    await expect(page.locator('.stat', { hasText: 'Removed' })).toContainText('2');
    await page.getByLabel('Remove duplicate rows').uncheck();
    await expect(page.locator('.stat', { hasText: 'Removed' })).toContainText('1');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save JSON' }).click();
    expect((await dl).suggestedFilename()).toBe('data.json');
    await page.locator('input[type=file]').setInputFiles({ name: 'tabs.tsv', mimeType: 'text/tab-separated-values', buffer: Buffer.from('a\tb\n1\t2\n') });
    await expect(page.getByRole('heading', { name: 'tabs.tsv' })).toBeVisible();
    await expect(page.locator('.stat', { hasText: 'Columns' })).toContainText('2');
  });
  test('JSON ↔ CSV: nested JSON becomes dotted columns; CSV becomes typed JSON; bad JSON shows a message', async ({ page }) => {
    await page.goto('/data/json-csv');
    await expect(page.getByRole('region', { name: 'CSV result' })).toContainText('address.city');
    await page.getByLabel('JSON', { exact: true }).fill('{"a":');
    await expect(tool(page).getByRole('alert')).toContainText('That is not valid JSON');
    await page.getByRole('button', { name: 'CSV → JSON' }).click();
    await page.getByLabel('CSV', { exact: true }).fill('id,zip\n1,007');
    await expect(page.getByLabel('JSON result')).toContainText('"id": 1');
    await expect(page.getByLabel('JSON result')).toContainText('"zip": "007"');
    await page.getByLabel('Detect numbers').uncheck();
    await expect(page.getByLabel('JSON result')).toContainText('"id": "1"');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await dl).suggestedFilename()).toBe('data.json');
  });
  test('Merge CSV files: the three samples line up by column name; duplicates removed; saved as merged.csv', async ({ page }) => {
    await page.goto('/data/merge-csv-files');
    await expect(page.locator('.stat', { hasText: 'Files' })).toContainText('3');
    await expect(page.locator('.stat', { hasText: 'Rows' })).toContainText('31');
    await expect(page.getByRole('region', { name: 'Merged table' })).toContainText('source_file');
    await page.getByLabel('Remove duplicate rows').check();
    await expect(page.locator('.stat', { hasText: 'Duplicates removed' })).toContainText('0'); // the demo's March "dup" row differs in its notes
    // Remove works on the samples too.
    await page.getByRole('button', { name: 'Remove mar.csv' }).click();
    await expect(page.locator('.stat', { hasText: 'Files' })).toContainText('2');
    await expect(page.getByRole('region', { name: 'Merged table' })).not.toContainText('notes');
    // The user's files replace the samples (Sebin, 2026-12-13): no sample row is left, and the twins are one duplicate.
    const twin = { mimeType: 'text/csv', buffer: Buffer.from('order_id,amount\nX-1,5\n') };
    await page.locator('input[type=file]').setInputFiles([{ name: 'x1.csv', ...twin }, { name: 'x2.csv', ...twin }]);
    await expect(page.locator('.stat', { hasText: 'Files' })).toContainText('2');
    await expect(page.locator('.stat', { hasText: 'Duplicates removed' })).toContainText('1');
    await expect(page.getByRole('button', { name: /^Remove (jan|feb|mar)\.csv$/ })).toHaveCount(0);
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save merged CSV' }).click();
    expect((await dl).suggestedFilename()).toBe('merged.csv');
  });
  test('Split a large CSV: the 2,500-row sample splits by rows and by region; a part and the ZIP save', async ({ page }) => {
    await page.goto('/data/split-a-large-csv');
    await expect(page.locator('.stat', { hasText: 'Rows' })).toContainText('2,500');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('3 parts');
    await page.getByLabel('Rows per part').fill('500');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('5 parts');
    await page.getByRole('group', { name: 'Split' }).getByRole('button', { name: 'By column value' }).click();
    await expect(page.getByLabel('Column')).toHaveValue('region');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('5 parts');
    await expect(page.locator('[aria-label="Parts"]')).toContainText('orders-sample-Abu-Dhabi.csv');
    let dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save orders-sample-Dubai.csv' }).click();
    expect((await dl).suggestedFilename()).toBe('orders-sample-Dubai.csv');
    dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save all as ZIP' }).click();
    expect((await dl).suggestedFilename()).toBe('orders-sample-parts.zip');
    await page.locator('input[type=file]').setInputFiles({ name: 'tiny.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,=2+3\n') });
    await expect(page.getByLabel('Column')).toHaveValue('a');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('1 part');
  });
  test('Join two CSVs: the samples join on customer_id; the three join types; a key change; saved as joined.csv', async ({ page }) => {
    await page.goto('/data/join-two-csvs');
    await expect(page.getByLabel('Key column').first()).toHaveValue('customer_id');
    await expect(page.locator('.stat', { hasText: /^Matched/ })).toContainText('3');
    await expect(page.locator('.stat', { hasText: 'Result rows' })).toContainText('6');
    await page.getByRole('button', { name: 'Only matches' }).click();
    await expect(page.locator('.stat', { hasText: 'Result rows' })).toContainText('4');
    await page.getByRole('button', { name: 'Only unmatched' }).click();
    await expect(page.getByRole('region', { name: 'Joined table' })).toContainText('Omar Khan');
    await expect(page.getByRole('region', { name: 'Joined table' })).not.toContainText('order_id');
    await page.locator('#kR').selectOption('order_id');
    await expect(page.locator('.stat', { hasText: /^Matched/ })).toContainText('0');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save CSV' }).click();
    expect((await dl).suggestedFilename()).toBe('joined.csv');
  });
  test('Anonymise a CSV: guessed choices on the sample; changing a column; saved as anonymised.csv', async ({ page }) => {
    await page.goto('/data/anonymise-a-csv');
    const t = page.getByRole('region', { name: 'Anonymised table' });
    await expect(t).toContainText('Person 001');
    await expect(t).toContainText('user001@example.invalid');
    await expect(t).not.toContainText('aisha@example.com');
    await expect(page.getByLabel('phone', { exact: true })).toHaveValue('mask');
    await page.getByLabel('city', { exact: true }).selectOption('drop');
    await expect(t).not.toContainText('Dubai');
    await page.getByLabel('name', { exact: true }).selectOption('keep');
    await expect(t).toContainText('Aisha Rahman');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save CSV' }).click();
    expect((await dl).suggestedFilename()).toBe('anonymised.csv');
  });
  test('JSON formatter: the sample formats; indent, sort and minify; an error gives line and column; saved as data.json', async ({ page }) => {
    await page.goto('/dev/json-formatter');
    const ta = page.getByLabel('JSON', { exact: true });
    await expect(page.locator('.msg.ok')).toHaveText('Valid JSON');
    await expect(ta).toHaveValue(/^\{\n {2}"tool": "compress-pdf",/);
    await page.getByRole('button', { name: '4 spaces' }).click();
    await expect(ta).toHaveValue(/^\{\n {4}"tool"/);
    await page.getByLabel('Sort keys').check();
    await expect(ta).toHaveValue(/^\{\n {4}"engine"/);
    await page.getByRole('button', { name: 'Minify' }).click();
    await expect(ta).toHaveValue(/^\{"engine":"pdf-lib",/);
    await expect(page.locator('.stat', { hasText: 'Keys' })).toContainText('8');
    await ta.fill('{\n  "a": 1,\n}');
    await page.getByRole('button', { name: 'Format' }).click();
    await expect(page.locator('.msg.err')).toContainText('(line 3, column 1)');
    await ta.fill('{"id":12345678901234567890}');
    await page.getByRole('button', { name: 'Minify' }).click();
    await expect(ta).toHaveValue('{"id":12345678901234567890}');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save .json' }).click();
    expect((await dl).suggestedFilename()).toBe('data.json');
  });
  test('Diff checker: the sample shows 3 added and 2 removed; ignore spacing; changes only', async ({ page }) => {
    await page.goto('/dev/diff-checker');
    await expect(page.getByText('+3 added')).toBeVisible();
    await expect(page.getByText('−2 removed')).toBeVisible();
    const out = page.getByRole('region', { name: 'Differences' });
    await expect(out.locator('.add').first()).toHaveText('+ You are a senior editor.');
    await page.getByLabel('Changes only').check();
    await expect(out).not.toContainText('Use simple words.');
    await page.getByLabel('Original').fill('a  b');
    await page.getByLabel('Changed').fill('a b');
    await expect(page.getByText('+1 added')).toBeVisible();
    await page.getByLabel('Ignore spacing').check();
    await expect(out).toHaveText('No differences.');
  });
  test('Regex tester: the sample finds two emails with groups; flags; a runaway pattern is stopped after 1 second', async ({ page }) => {
    await page.goto('/dev/regex-tester');
    await expect(page.getByLabel('Match count')).toHaveText('2');
    await expect(page.getByRole('region', { name: 'Highlighted matches' }).locator('mark')).toHaveText(['aisha@example.com', 'omar@mail.example.ae']);
    await expect(page.locator('td', { hasText: '$2: mail.example.ae' })).toBeVisible();
    await page.getByRole('button', { name: 'g · global' }).click();
    await expect(page.getByLabel('Match count')).toHaveText('1');
    await page.getByLabel('Pattern').fill('(');
    await expect(page.locator('.msg.err')).toContainText('Invalid regular expression');
    await page.getByLabel('Pattern').fill('^(a+)+$');
    await page.getByLabel('Test text').fill('a'.repeat(40) + '!');
    await expect(page.locator('.msg.err')).toHaveText('Stopped after 1 second: this pattern backtracks too much on this text.', { timeout: 5000 });
    await page.getByLabel('Test text').fill('aaa');
    await expect(page.getByLabel('Match count')).toHaveText('1');
  });
  test('Decoder: the sample JWT decodes with a warning; Base64 and URL encode, decode and swap', async ({ page }) => {
    await page.goto('/dev/jwt-base64-and-url-decoder');
    await expect(page.getByRole('region', { name: 'Payload' })).toContainText('"sub": "user_42"');
    await expect(page.getByText('Signature not verified.')).toBeVisible();
    await expect(page.getByText('Expired')).toBeVisible();
    await page.getByRole('button', { name: 'Base64' }).click();
    await expect(page.getByRole('region', { name: 'Result' })).toHaveText('RmlsZXMgbmV2ZXIgbGVhdmUgdGhpcyB0YWIg4pyT');
    await page.getByRole('button', { name: 'Use result as input' }).click();
    await expect(page.getByRole('region', { name: 'Result' })).toHaveText('Files never leave this tab ✓');
    await page.getByRole('button', { name: 'URL' }).click();
    await expect(page.getByRole('cell', { name: 'home page' })).toBeVisible();
    await page.getByRole('button', { name: 'Decode' }).click();
    await page.getByLabel('Text').fill('%E0%A4%A');
    await expect(page.locator('.msg.err')).toHaveText('That is not valid URL encoding.');
  });
  test('JSON to TypeScript: the sample gives User, Order and Address; zod and JSON Schema views; an error has a location', async ({ page }) => {
    await page.goto('/dev/json-to-typescript');
    const out = page.getByRole('region', { name: 'Generated code' });
    await expect(page.locator('.msg.ok')).toHaveText('Merged 2 items into one type.');
    await expect(out).toContainText('export interface User {');
    await expect(out).toContainText('phone?: string;');
    await expect(out).toContainText('zip: null | string;');
    await page.getByRole('button', { name: 'zod' }).click();
    await expect(out).toContainText('export const UserSchema = z.object({');
    await page.getByRole('button', { name: 'JSON Schema' }).click();
    await expect(out).toContainText('"$schema": "https://json-schema.org/draft/2020-12/schema"');
    let dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save' }).click();
    expect((await dl).suggestedFilename()).toBe('schema.json');
    await page.getByLabel('JSON', { exact: true }).fill('{"a":}');
    await expect(page.locator('.msg.err')).toContainText('(line 1, column 6)');
    await page.getByRole('button', { name: 'TypeScript' }).click();
    await page.getByLabel('JSON', { exact: true }).fill('{"a":1}');
    dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save' }).click();
    expect((await dl).suggestedFilename()).toBe('types.ts');
  });
  test('Timestamp and time zones: a timestamp shows every zone; milliseconds; a bad value; Now', async ({ page }) => {
    await page.goto('/dev/timestamp-and-time-zones');
    await ready(page, 'Unix timestamp');
    await page.getByLabel('Unix timestamp').fill('1765300000');
    await expect(tool(page).getByRole('heading', { level: 2 })).toContainText('2025-12-09T17:06:40Z');
    await expect(page.getByRole('row', { name: /Dubai/ })).toContainText('9 Dec 2025');
    await expect(page.getByRole('row', { name: /Dubai/ })).toContainText('21:06:40');
    await page.getByLabel('Unix timestamp').fill('1765300000123');
    await expect(page.locator('.stat', { hasText: 'Milliseconds' })).toContainText('1765300000123');
    await page.getByLabel('Unix timestamp').fill('soon');
    await expect(tool(page).getByRole('heading', { level: 2 })).toHaveText('Not a valid date');
    await page.getByRole('button', { name: 'Now' }).click();
    await expect(tool(page).getByRole('heading', { level: 2 })).toContainText('now');
  });
  test('Markdown to HTML: the sample previews; unsafe HTML is cleaned under Trusted Types; HTML view; saved as document.html', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && /Trusted|Content Security/i.test(m.text())) errors.push(m.text()); });
    await page.goto('/dev/markdown-to-html');
    const pv = page.getByRole('region', { name: 'Preview' });
    await expect(pv.getByRole('heading', { name: 'Release notes' })).toBeVisible();
    await expect(pv.getByRole('cell', { name: '50–90%' })).toBeVisible();
    await page.getByLabel('Markdown').fill('# Hi\n\n<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>\n\n[x](javascript:alert(1)) [web](https://example.com)');
    await expect(pv.getByRole('heading', { name: 'Hi' })).toBeVisible();
    await expect(page.locator('.msg.warn')).toContainText('removed');
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(pv.getByRole('link', { name: 'web' })).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(pv.getByRole('link', { name: 'x' })).toHaveCount(0);
    await page.getByRole('button', { name: 'HTML', exact: true }).click();
    await expect(page.getByRole('region', { name: 'HTML source' })).toContainText('<h1>Hi</h1>');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save .html' }).click()]);
    expect(dl.suggestedFilename()).toBe('document.html');
    expect(errors).toEqual([]);
  });
  test('Word and character counter: the sample counts; typing updates; Arabic; Clear; Count tokens hands the text over', async ({ page }) => {
    await page.goto('/text/word-and-character-counter');
    const counts = page.getByRole('group', { name: 'Counts' });
    await expect(counts.locator('.stat', { hasText: 'Words' })).toContainText('50');
    await expect(counts.locator('.stat', { hasText: 'Reading' })).toContainText('13 sec');
    // The demo shows the same top words for this sample (legacy-runtime.js, run on the same text): every word appears
    // once, so the first eight kept words in order: statement, purpose, want, study, computer, engineering, because,
    // building, each · 1. "privacy" is further down and not shown, in the demo or here.
    await expect(page.locator('.tag')).toHaveText(['statement · 1', 'purpose · 1', 'want · 1', 'study · 1', 'computer · 1', 'engineering · 1', 'because · 1', 'building · 1']);
    await page.getByLabel('Text').fill('مرحبا بالعالم. كيف حالك؟');
    await expect(counts.locator('.stat', { hasText: 'Words' })).toContainText('4');
    await expect(counts.locator('.stat', { hasText: 'Sentences' })).toContainText('2');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByLabel('Text')).toBeFocused();
    await expect(page.getByText('Type to see repeated words.')).toBeVisible();
    await page.getByLabel('Text').fill('Hand this text to the token counter.');
    await page.getByRole('button', { name: 'Count tokens' }).click();
    await expect(page).toHaveURL(/\/ai\/token-counter/);
    await expect(page.getByLabel('Text to count')).toHaveValue('Hand this text to the token counter.');
  });
  test('ZIP create and extract: sample files zip and save; the sample ZIP opens with paths; a single file saves by name', async ({ page }) => {
    await page.goto('/files/zip-create-and-extract');
    await page.getByRole('button', { name: 'Add sample files' }).click();
    await expect(page.locator('.stat', { hasText: 'Files' })).toContainText('3');
    await page.getByLabel('ZIP name').fill('handout');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Create and save ZIP' }).click()]);
    expect(dl.suggestedFilename()).toBe('handout.zip');
    await expect(page.locator('.stat', { hasText: 'ZIP size' })).not.toContainText('–');
    await page.getByRole('button', { name: 'Open ZIP' }).click();
    const list = page.getByRole('list', { name: 'Files in the ZIP' });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expect(list).toContainText('project/data/customers.csv');
    const [one] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save project/data/customers.csv' }).click()]);
    expect(one.suggestedFilename()).toBe('customers.csv');
  });
  test('Encrypt a file or text: sample text encrypts to a block and decrypts back; mismatch and wrong password show messages', async ({ page }) => {
    await page.goto('/files/encrypt-a-file-or-text');
    await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
    await page.getByLabel('Repeat password').fill('correct horse batter');
    await page.getByRole('button', { name: 'Encrypt', exact: true }).last().click();
    await expect(page.locator('.msg.err')).toHaveText('The passwords do not match.');
    await page.getByLabel('Repeat password').fill('correct horse battery');
    await expect(page.getByRole('progressbar', { name: 'Password strength' })).toHaveAttribute('aria-valuenow', '100');
    await page.getByRole('button', { name: 'Encrypt', exact: true }).last().click();
    const block = await page.getByRole('region', { name: 'Encrypted block' }).textContent();
    expect(block).toMatch(/^TEtFTkMx/);
    await page.getByRole('button', { name: 'Decrypt', exact: true }).first().click();
    await page.getByLabel('Or text').fill(block!);
    await page.getByRole('button', { name: 'Decrypt', exact: true }).last().click();
    await expect(page.getByRole('region', { name: 'Decrypted text' })).toContainText('correct-horse-battery-staple (sample)');
    await page.getByLabel('Password', { exact: true }).fill('a wrong password');
    await page.getByRole('button', { name: 'Decrypt', exact: true }).last().click();
    await expect(page.locator('.msg.err')).toHaveText('Wrong password, or the file was changed.');
  });
  test('QR code generator: the sample link draws; Wi-Fi mode; too much text shows the limit; Save PNG and SVG', async ({ page }) => {
    await page.goto('/utility/qr-code-generator');
    await expect(page.getByRole('img', { name: 'QR code' })).toBeVisible();
    await expect(page.getByText('25×25 modules')).toBeVisible();
    const [svg] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save SVG' }).click()]);
    expect(svg.suggestedFilename()).toBe('qr-code.svg');
    const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save PNG' }).click()]);
    expect(png.suggestedFilename()).toBe('qr-code.png');
    await page.getByRole('button', { name: 'Wi-Fi' }).click();
    await expect(page.getByLabel('Network name')).toHaveValue('Office-Guest');
    await expect(page.getByText('Anyone who scans this code')).toBeVisible();
    await page.getByLabel('Security').selectOption('nopass');
    await expect(page.getByLabel('Password')).toHaveCount(0);
    await page.getByRole('button', { name: 'Link or text' }).click();
    await page.getByLabel('Error correction').selectOption('H');
    await page.getByLabel('Link or text').fill('x'.repeat(1300));
    await expect(page.locator('.msg.err')).toContainText('1,273 fit');
  });
  test('Password generator: a password appears only in the browser; length, sets and passphrase; New password changes it', async ({ page, request }) => {
    const html = await (await request.get('/utility/password-generator')).text();
    expect(html).not.toMatch(/role="status"[^>]*>[^<]+</);
    await page.goto('/utility/password-generator');
    const out = page.getByRole('status', { name: 'Password' });
    await expect(out).toHaveText(/^.{20}$/);
    const first = await out.textContent();
    await page.getByRole('button', { name: 'New password' }).click();
    await expect(out).not.toHaveText(first!);
    await page.getByLabel('Length').fill('32');
    await expect(out).toHaveText(/^.{32}$/);
    await page.getByLabel('Symbols !@#').uncheck();
    await expect(out).toHaveText(/^[A-Za-z2-9]{32}$/);
    await page.getByRole('button', { name: 'Passphrase' }).click();
    await expect(out).toHaveText(/^([a-z]+-){6}\d{1,2}$/);
    await expect(page.locator('.stat', { hasText: 'Strength' })).toContainText('Fair');
  });
  test('Portfolio PDF maker: six sample boards build a PDF under the limit and save by the cover title', async ({ page }) => {
    await page.goto('/design/portfolio-pdf-maker');
    await page.getByRole('button', { name: 'Try 6 sample images' }).click();
    await expect(page.getByText('6. project-6.jpg')).toBeVisible();
    await expect(page.locator('.stat', { hasText: 'Pages' })).toContainText('4');
    await page.getByLabel('Per page').selectOption('4');
    await expect(page.locator('.stat', { hasText: 'Pages' })).toContainText('3');
    await page.getByLabel('Cover title').fill('Studio work 2026');
    await page.getByLabel('Size limit (MB)').fill('1');
    await page.getByRole('button', { name: 'Build PDF' }).click();
    await expect(page.getByText(/^Fits under 1 MB \(\d pass(es)?, \d+% quality\)\.$/)).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save PDF' }).click();
    expect((await dl).suggestedFilename()).toBe('Studio-work-2026.pdf');
    await page.getByLabel('Cover title').fill('Changed');
    await expect(page.getByRole('button', { name: 'Save PDF' })).toBeDisabled();
  });

  test('Sketch to clean line art: the sample sketch cleans, traces to SVG and saves both', async ({ page }) => {
    await page.goto('/design/sketch-to-clean-line-art');
    await page.getByRole('button', { name: 'Try a sample sketch' }).click();
    await expect(page.getByRole('img', { name: 'Clean line art' })).toBeVisible();
    await expect(page.getByText('1400×1000px')).toBeVisible();
    await page.getByRole('button', { name: 'SVG trace' }).click();
    await expect(page.getByRole('img', { name: 'SVG trace' })).toBeVisible();
    await expect(page.getByText(/^[\d,]+ shapes? · [\d.]+ (B|KB|MB) SVG$/)).toBeVisible();
    let dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save SVG' }).click();
    expect((await dl).suggestedFilename()).toBe('sketch-photo.svg');
    dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save PNG' }).click();
    expect((await dl).suggestedFilename()).toBe('sketch-photo-clean.png');
    await page.getByRole('button', { name: 'Original' }).click();
    await expect(page.getByRole('img', { name: 'Original photo' })).toBeVisible();
    await page.getByLabel(/Line sensitivity/).fill('3');
    await page.getByLabel(/Remove specks/).fill('80');
    await page.getByRole('button', { name: 'Clean image' }).click();
    await expect(page.getByRole('img', { name: 'Clean line art' })).toBeVisible();
  });

  test('Sun path and climate: Dubai sun facts, a polar city, bad coordinates, and an EPW file', async ({ page }) => {
    await page.goto('/design/sun-path-and-climate');
    await ready(page, 'Date');
    await page.getByLabel('Date').fill('2026-12-21');
    await expect(page.getByRole('heading', { name: 'Dubai, 21 Dec 2026' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Sun path diagram' })).toBeVisible();
    await expect(page.locator('.stat', { hasText: 'Max altitude' })).toContainText(/4[01]\.\d°/);
    await page.getByLabel('Time').fill('720');
    await expect(page.locator('.stat', { hasText: 'Shadow' })).toContainText(/1[01]\.\d m to N/);
    await page.getByLabel('Latitude').fill('69.65');
    await expect(page.getByRole('heading', { name: 'Custom, 21 Dec 2026' })).toBeVisible();
    await expect(page.locator('.stat', { hasText: 'Sunrise' })).toContainText('—');
    await page.getByLabel('Latitude').fill('95');
    await expect(page.getByText('Latitude must be between −90 and 90.').first()).toBeVisible();
    const rows = Array.from({ length: 8760 }, (_, i) => { const f = new Array(35).fill('0'); f[0] = '2010'; f[1] = String(Math.min(12, Math.floor(i / 730) + 1)); f[3] = String(i % 24 + 1); f[6] = '24'; f[8] = '50'; f[20] = '315'; f[21] = '4'; return f.join(','); });
    const text = ['LOCATION,Test Site,,ARE,src,1,25.25,55.36,4.0,10', 'D', 'T', 'G', 'H', 'C1', 'C2', 'DP', ...rows].join('\n');
    await page.locator('input[type=file]').setInputFiles({ name: 'site.epw', mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    await expect(page.getByText('Test Site: 8,760 hourly records')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Wind rose' })).toBeVisible();
    await expect(page.locator('.stat', { hasText: 'Prevailing wind' })).toContainText('NW');
    await expect(page.locator('.stat', { hasText: 'Comfortable hours' })).toContainText('100%');
    await expect(page.getByRole('heading', { name: /^Test Site, ARE, / })).toBeVisible();
  });

  test('LLM cost calculator: cheapest first, a price edit re-ranks and is kept after reload', async ({ page }) => {
    await page.goto('/ai/llm-cost-calculator');
    await expect(tool(page).getByRole('heading', { level: 2 })).toHaveText('Option C costs about $46.80 a month; Option B about $531.00');
    await page.getByLabel('Input price of option 2').fill('0.1');
    await page.getByLabel('Output price of option 2').fill('0.1');
    await expect(tool(page).getByRole('heading', { level: 2 })).toContainText('Option B costs about $9.30 a month');
    await page.reload();
    await expect(tool(page).getByRole('heading', { level: 2 })).toContainText('Option B costs about $9.30 a month');
  });
});
