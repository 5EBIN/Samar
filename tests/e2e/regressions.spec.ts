// Regressions for app bugs found by the real-world test pass (Sebin, 2026-12-13). Each has its own commit.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';

test.describe('regressions', () => {
  // Bug 1: the image tools load a sample on open. A photo dropped before the sample arrived was replaced by the sample
  // when the sample came in (seen in the real-world chain on Remove EXIF). The engine worker is held back here so the
  // sample is still on its way when the photo is dropped.
  for (const route of ['/image/remove-exif-and-location', '/image/compress-image-to-kb', '/image/blur-and-redact-an-image', '/image/image-compressor', '/image/image-converter', '/image/resize-and-crop']) {
    test(`A photo dropped while the sample is still loading stays on ${route}`, async ({ page }) => {
      // The sample is drawn on a canvas and encoded with toBlob; hold every encode until released, so the sample is
      // still on its way when the photo is dropped (reading the photo's size needs no encode).
      await page.addInitScript(() => {
        const w = window as unknown as { __hold: boolean; __held: (() => void)[]; __release(): void };
        w.__hold = true; w.__held = [];
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, ...a: Parameters<HTMLCanvasElement['toBlob']>) {
          if (w.__hold) { w.__held.push(() => toBlob.apply(this, a)); return; }
          toBlob.apply(this, a);
        };
        w.__release = () => { w.__hold = false; for (const f of w.__held.splice(0)) f(); };
      });
      await page.goto(route);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __held: unknown[] }).__held.length)).toBeGreaterThanOrEqual(1);
      await page.locator('input[type=file]').first().setInputFiles('tests/fixtures/real-world/made/coffee-with-gps.jpg');
      await expect(page.getByText('coffee-with-gps.jpg').first()).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => (window as unknown as { __release(): void }).__release()); // now the sample arrives
      await page.waitForTimeout(1500); // time for a late sample to land
      await expect(page.getByText('coffee-with-gps.jpg').first()).toBeVisible();
      await expect(page.getByText('Sample image. Drop your own to replace it.')).toHaveCount(0);
      await expect(page.getByText(/^(sample|screenshot-sample)\.png/)).toHaveCount(0);
    });
  }

  // Bug 2: Excel to CSV, Organize PDF and Open ZIP make a sample in the engine worker when they open. A file dropped
  // while the sample was being made was replaced by it once it came back (seen in the real-world chain on Excel to CSV).
  // Messages to the engine worker are held back here, so the sample is still being made when the file is dropped.
  const holdWorker = (page: Page) => page.addInitScript(() => {
    const w = window as unknown as { __q: [Worker, unknown, unknown][]; __hold: boolean; __release(): void };
    w.__q = []; w.__hold = true;
    // Only the app's engine worker (pdf.js runs its own worker for reading the dropped file, which goes on as usual).
    const engines = new WeakSet<Worker>();
    const W = window.Worker;
    window.Worker = class extends W { constructor(u: string | URL, o?: WorkerOptions) { super(u, o); if (o?.name === 'localkit-engines') engines.add(this); } };
    const post = W.prototype.postMessage as (this: Worker, m: unknown, t?: unknown) => void;
    W.prototype.postMessage = function (this: Worker, m: unknown, t?: unknown) {
      if (w.__hold && engines.has(this)) { w.__q.push([this, m, t]); return; }
      post.call(this, m, t);
    } as typeof W.prototype.postMessage;
    w.__release = () => { w.__hold = false; for (const [k, m, t] of w.__q.splice(0)) post.call(k, m, t); };
  });
  const held = (page: Page) => page.evaluate(() => (window as unknown as { __q: unknown[] }).__q.length);
  const release = (page: Page) => page.evaluate(() => (window as unknown as { __release(): void }).__release());
  const cases: { route: string; open?: string; file: { name: string; mimeType: string; buffer: Buffer } | string; mine: RegExp; sample: RegExp }[] = [
    { route: '/data/excel-csv', file: 'tests/fixtures/real-world/made/airports-ae-in-om.xlsx', mine: /^airports-ae-in-om\.xlsx: 2 sheets$/, sample: /customers-sample\.xlsx/ },
    { route: '/pdf/organize-pdf-pages', file: 'tests/fixtures/real-world/made/handbook-12-pages.pdf', mine: /^12 pages$/, sample: /^6 pages$/ },
    { route: '/files/zip-create-and-extract', open: 'Open ZIP', file: { name: 'mine.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'mine/a.txt': new TextEncoder().encode('mine') })) }, mine: /^mine\.zip$/, sample: /^sample\.zip$/ },
  ];
  for (const c of cases) {
    test(`A file dropped while the sample is being made stays on ${c.route}`, async ({ page }) => {
      await holdWorker(page);
      await page.goto(c.route);
      if (c.open) {
        await page.getByRole('button', { name: c.open }).click();
        await expect.poll(() => held(page)).toBeGreaterThanOrEqual(1);
        // Opening the mode starts a new sample; the queue may also hold messages from the first mode's start-up.
      } else await expect.poll(() => held(page)).toBeGreaterThanOrEqual(1);
      await page.locator('input[type=file]').first().setInputFiles(c.file);
      await page.waitForTimeout(500);
      await release(page); // now the sample is made and comes back after the file was dropped
      const mine = page.getByText(c.mine).or(page.getByRole('heading', { name: c.mine }));
      await expect(mine.first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1500); // time for a late sample to land
      await expect(mine.first()).toBeVisible();
      await expect(page.getByText(c.sample).or(page.getByRole('heading', { name: c.sample }))).toHaveCount(0);
    });
  }

  // Bug 6: Image compressor, Image converter and Resize and crop work out a new result after every change. Until it
  // came back, Save still saved the result for the settings (or the image) before the change: in the real-world pass,
  // "1080 wide" then Save on a 17 MB PNG saved the 320 px result of the photo before it. Encodes are held back here so
  // the new result is still on its way when Save is checked.
  const holdEncodes = (page: Page) => page.addInitScript(() => {
    const w = window as unknown as { __hold: boolean; __held: (() => void)[]; __release(): void };
    w.__hold = false; w.__held = [];
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, ...a: Parameters<HTMLCanvasElement['toBlob']>) {
      if (w.__hold) { w.__held.push(() => toBlob.apply(this, a)); return; }
      toBlob.apply(this, a);
    };
    w.__release = () => { w.__hold = false; for (const f of w.__held.splice(0)) f(); };
  });
  const hold = (page: Page) => page.evaluate(() => { (window as unknown as { __hold: boolean }).__hold = true; });
  const releaseEncodes = (page: Page) => page.evaluate(() => (window as unknown as { __release(): void }).__release());
  const heldEncodes = (page: Page) => page.evaluate(() => (window as unknown as { __held: unknown[] }).__held.length);
  const stale: { route: string; save: string; change(page: Page): Promise<void>; name: RegExp }[] = [
    { route: '/image/resize-and-crop', save: 'Save', change: p => p.getByRole('button', { name: '50%' }).click(), name: /^sample-700x450\.png$/ },
    { route: '/image/image-compressor', save: 'Save image', change: async p => { await p.locator('#qf').selectOption('image/jpeg'); }, name: /^sample\.jpg$/ },
    { route: '/image/image-converter', save: 'Save as PNG', change: p => p.locator('#vq').fill('40'), name: /^sample\.png$/ },
  ];
  for (const c of stale) {
    test(`Save waits for the result of the latest change on ${c.route}`, async ({ page }) => {
      await holdEncodes(page);
      await page.goto(c.route);
      const save = page.getByRole('button', { name: c.save, exact: true });
      await expect(save).toBeEnabled({ timeout: 30_000 }); // the sample's result is ready
      await hold(page);
      await c.change(page);
      await expect.poll(() => heldEncodes(page)).toBeGreaterThanOrEqual(1); // the new result is on its way
      await expect(save).toBeDisabled();
      await releaseEncodes(page);
      await expect(save).toBeEnabled({ timeout: 30_000 });
      const dl = page.waitForEvent('download');
      await save.click();
      expect((await dl).suggestedFilename()).toMatch(c.name);
    });
  }

  // Bug 7: Merge PDF, Images to PDF, Merge CSV files and Portfolio PDF maker quietly dropped a file of the wrong type
  // (a drag and drop ignores the picker's type filter), so the person did not know it was left out.
  const wrong: { route: string; ok: string; says: string }[] = [
    { route: '/pdf/merge-pdf', ok: 'tests/fixtures/real-world/made/handbook-12-pages.pdf', says: 'notes.docx is not a PDF, so it was left out.' },
    { route: '/pdf/images-to-pdf', ok: 'tests/fixtures/real-world/web/rocket.jpg', says: 'notes.docx is not an image, so it was left out.' },
    { route: '/data/merge-csv-files', ok: 'tests/fixtures/real-world/made/airport-types.csv', says: 'notes.docx is not a CSV or TSV file, so it was left out.' },
    { route: '/design/portfolio-pdf-maker', ok: 'tests/fixtures/real-world/web/rocket.jpg', says: 'notes.docx is not an image, so it was left out.' },
  ];
  for (const c of wrong) {
    test(`A file of the wrong type is named, not dropped quietly, on ${c.route}`, async ({ page }) => {
      await page.goto(c.route);
      await page.waitForFunction(() => { const i = document.querySelector('input[type=file]'); return !!i && Object.keys(i).some(k => k.startsWith('__reactProps')); });
      await page.locator('input[type=file]').first().setInputFiles([{ name: c.ok.split('/').pop()!, mimeType: c.ok.endsWith('.pdf') ? 'application/pdf' : c.ok.endsWith('.csv') ? 'text/csv' : 'image/jpeg', buffer: readFileSync(c.ok) }, { name: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK notes') }]);
      await expect(page.locator('.msg.warn', { hasText: c.says })).toBeVisible();
      await expect(page.getByText(c.ok.split('/').pop()!).first()).toBeVisible();
    });
  }

  // Bug 8: an empty CSV loaded into Join two CSVs, Anonymise a CSV or Excel ↔ CSV emptied the box without a word, so
  // Join only said "Add both files." as if no file had been loaded.
  for (const [route, label] of [['/data/join-two-csvs', 'Lookup file: file'], ['/data/anonymise-a-csv', 'Data: file'], ['/data/excel-csv', 'CSV: file']] as const) {
    test(`An empty CSV is named as empty on ${route}`, async ({ page }) => {
      await page.goto(route);
      await page.waitForFunction(() => { const i = document.querySelector('input[type=file]'); return !!i && Object.keys(i).some(k => k.startsWith('__reactProps')); });
      if (route === '/data/excel-csv') await page.getByRole('button', { name: 'CSV → Excel' }).click();
      await page.getByLabel(label).setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.alloc(0) });
      await expect(page.locator('.msg.warn', { hasText: 'empty.csv is empty.' })).toBeVisible();
    });
  }

  // Bug 9: the feedback analyser read Arabic or Hindi comments as all Unsure without saying why (its sentiment reads
  // English only).
  test('Comments not in English are named as such in the feedback analyser', async ({ page }) => {
    await page.goto('/research/feedback-and-review-analyser');
    await page.waitForFunction(() => { const i = document.querySelector('input[type=file]'); return !!i && Object.keys(i).some(k => k.startsWith('__reactProps')); });
    const csv = 'id,comment\n1,التطبيق ممتاز جدا\n2,डिलीवरी बहुत धीमी है\n3,The courier was late again.\n';
    await page.locator('input[type=file]').first().setInputFiles({ name: 'mixed.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.locator('.msg.warn', { hasText: '2 of 3 comments are not in English. Sentiment here reads English only, so they show as Unsure.' })).toBeVisible();
    // An English-only file shows no such note.
    await page.locator('input[type=file]').first().setInputFiles({ name: 'en.csv', mimeType: 'text/csv', buffer: Buffer.from('id,comment\n1,Great service\n2,Too slow\n') });
    await expect(page.getByText('Too slow')).toBeVisible();
    await expect(page.locator('.msg.warn', { hasText: 'not in English' })).toHaveCount(0);
  });

  // Bug 10: the prompt linter gave an empty box a score of 44, and scored a prompt in Arabic or Hindi low without saying
  // its checks look for English wording.
  test('The prompt linter scores nothing for an empty box and names a prompt not in English', async ({ page }) => {
    await page.goto('/ai/prompt-linter');
    await expect(page.locator('.big')).toHaveText('33');
    await page.getByLabel('Prompt').fill('');
    await expect(page.getByText('Type or paste a prompt to see its score.')).toBeVisible();
    await expect(page.locator('.big')).toHaveCount(0);
    await page.getByLabel('Prompt').fill('أنت محرر. أعد كتابة النص التالي في خمس نقاط، أقل من ٨٠ كلمة.');
    await expect(page.locator('.msg.warn')).toHaveText('These checks look for English wording, so a prompt in another language scores low even when it is clear.');
    await expect(page.locator('.big')).toBeVisible();
    await page.getByLabel('Prompt').fill('You are a senior editor. Rewrite as 5 bullets.');
    await expect(page.locator('.msg.warn')).toHaveCount(0);
  });
  // Bug 11: the ATS checker scored an empty job description, or an empty resume, 70/100 ("Partial fit"): every
  // "0 of 0" part got full marks. Now it shows no score and says what to add.
  test('The ATS checker shows no score until both a resume and a job description are in', async ({ page }) => {
    await page.goto('/career/ats-and-resume-checker');
    await expect(page.locator('.big')).toBeVisible();
    await page.locator('#aj').fill('');
    await expect(page.getByText('Paste a job description to see a score.')).toBeVisible();
    await expect(page.locator('.big')).toHaveCount(0);
    await page.locator('#ar').fill('');
    await expect(page.getByText('Add a resume to see a score.')).toBeVisible();
    await expect(page.locator('.big')).toHaveCount(0);
    await page.locator('#ar').fill('Alex Morgan\nExperience\n- Built TypeScript and React apps for 5 years');
    await page.locator('#aj').fill('Requirements\n- 3+ years of TypeScript and React');
    await expect(page.locator('.big')).toBeVisible();
  });
});
