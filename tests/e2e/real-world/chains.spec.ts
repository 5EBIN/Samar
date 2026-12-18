// Real-world chains (Sebin, 2026-12-13): one test each; the file each step saves is the file the next step opens.
import fs from 'node:fs';
import sharp from 'sharp';
import { kb } from '../../../core/format';
import { parseCsv } from '../../../lib/csv';
import { AIRPORT_COLS, airportRows, XLSX_COUNTRIES } from '../../../scripts/real-world-fixtures.mjs';
import { dropped, expect, hydrated, setText, hasPhotoMetadata, made, pdfAllText, pdfInfo, pdfText, stat, test, tool, web } from './helpers';

test.describe('real-world chains', () => {
  test('Chain 1: photo → blur and redact → remove EXIF → 200 KB → images to PDF → compress → merge → organize → split → sign → redact → PDF to text → search → prompt with sources', async ({ page, rec, context }) => {
    test.setTimeout(600_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const photo = made('coffee-with-gps.jpg');
    expect(hasPhotoMetadata(fs.readFileSync(photo))).toBe(true);

    // 1. Blur and redact: a "face" box and a "plate" box, solid, saved as PNG.
    const blurred = await rec.step('Blur and redact: two boxes, save PNG', 'chain', async () => {
      await page.goto('/image/blur-and-redact-an-image');
      await dropped(page, photo);
      await expect(page.getByText('coffee-with-gps.jpg')).toBeVisible();
      await expect(stat(page, 'Boxes')).toContainText('0');
      await page.getByRole('button', { name: 'Solid' }).click();
      await page.getByText('Add a box by position').click();
      for (const [x, y, w, h] of [[220, 40, 140, 120], [40, 300, 200, 60]]) {
        await page.getByLabel('Left').fill(String(x)); await page.getByLabel('Top').fill(String(y));
        await page.getByLabel('Width').fill(String(w)); await page.getByLabel('Height').fill(String(h));
        await page.getByRole('button', { name: 'Add box' }).click();
      }
      await expect(stat(page, 'Boxes')).toContainText('2');
      return rec.download(() => page.getByRole('button', { name: 'Save PNG' }).click());
    });
    expect(blurred.name).toBe('coffee-with-gps-redacted.png');
    expect(hasPhotoMetadata(blurred.bytes)).toBe(false);
    // The boxes are solid: one colour inside.
    for (const [x, y, w, h] of [[220, 40, 140, 120], [40, 300, 200, 60]]) {
      const s = await sharp(await sharp(blurred.bytes).extract({ left: x! + 4, top: y! + 4, width: w! - 8, height: h! - 8 }).toBuffer()).stats();
      expect(s.channels.slice(0, 3).map(c => c.stdev).every(v => v < 1), `box at ${x},${y} is solid`).toBe(true);
    }
    await rec.shots('chain1 blur and redact');

    // 2. Remove EXIF: the redacted copy is already clean; the clean copy saves.
    const clean = await rec.step('Remove EXIF: check and save clean copy', 'chain', async () => {
      await page.goto('/image/remove-exif-and-location');
      await dropped(page, blurred.path);
      await expect(page.getByText(blurred.name)).toBeVisible();
      await expect(page.getByText(/^No hidden data found\./)).toBeVisible();
      return rec.download(() => page.getByRole('button', { name: 'Save clean copy' }).click());
    });
    expect(clean.name).toBe('coffee-with-gps-redacted-clean.png');
    expect(hasPhotoMetadata(clean.bytes)).toBe(false);

    // 3. Compress image to 200 KB.
    const small = await rec.step('Compress image to 200 KB', 'chain', async () => {
      await page.goto('/image/compress-image-to-kb');
      await dropped(page, clean.path);
      await expect(page.getByText(clean.name)).toBeVisible();
      await page.getByRole('button', { name: '200 KB' }).click();
      await expect(tool(page).locator('.msg.ok')).toBeVisible({ timeout: 60_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save image' }).click());
    });
    expect(clean.bytes.length).toBeGreaterThan(200 * 1024);
    expect(small.bytes.length).toBeLessThanOrEqual(200 * 1024);
    expect(small.name).toMatch(/\.jpg$/);

    // 4. Images to PDF: the compressed photo and two more photos (with GPS, which the PDF must not keep).
    const imgs = await rec.step('Images to PDF: 3 photos', 'chain', async () => {
      await page.goto('/pdf/images-to-pdf');
      await dropped(page, [small.path, made('chelsea-with-gps.jpg'), made('rocket-with-gps.jpg')]);
      await expect(page.getByText('3. rocket-with-gps.jpg')).toBeVisible();
      return rec.download(() => page.getByRole('button', { name: 'Create PDF' }).click());
    });
    expect(imgs.name).toBe('images.pdf');
    expect((await pdfInfo(imgs.bytes)).pages).toBe(3);
    expect(imgs.bytes.toString('latin1')).not.toMatch(/GPS|Exif\0/);

    // 5. Compress PDF, lossless and strong.
    const DONE = /^\d+% smaller\. [1-3] of 3 images made smaller; text and drawings unchanged\.$/;
    const lossless = await rec.step('Compress PDF: lossless', 'chain', async () => {
      await page.goto('/pdf/compress-pdf');
      await dropped(page, imgs.path);
      await expect(page.getByText('images.pdf')).toBeVisible();
      await page.getByRole('button', { name: 'Lossless' }).click();
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(stat(page, 'Saved')).not.toContainText('–', { timeout: 120_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save compressed PDF' }).click());
    });
    // Strong with its default settings first: on photos the images-to-PDF step already re-encoded, it may not shrink;
    // the tool must then say so and keep the original (Sebin, 2026-12-13: never a bigger file).
    const strongDefault = await rec.step('Compress PDF: strong, default settings', 'chain', async () => {
      await page.getByRole('button', { name: 'Strong' }).click();
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 120_000 });
      await expect(tool(page).locator('.msg')).toBeVisible();
      return { msg: await tool(page).locator('.msg').textContent(), saved: await stat(page, 'Saved').locator('b').textContent(),
        save: await page.getByRole('button', { name: /^Save (original|compressed) PDF$/ }).textContent(),
        size: await stat(page, 'Compressed').locator('b').textContent() };
    });
    rec.note(`Compress PDF strong (default settings) on the 3-photo PDF: "${strongDefault.msg}", saved ${strongDefault.saved}`);
    if (strongDefault.msg!.startsWith('Already optimised')) {
      expect(strongDefault.msg).toMatch(/^Already optimised: Strong mode came out at [\d.]+ (B|KB|MB), not below the original [\d.]+ (B|KB|MB), so your original file is kept\.$/);
      expect(strongDefault.save).toBe('Save original PDF');
      expect(strongDefault.size).toBe(kb(imgs.bytes.length));
    } else expect(strongDefault.msg).toMatch(DONE);
    // Group 10 part 3.3: Strong no longer has a resolution choice (it is always 100 dpi); the lowest quality replaces "screen resolution".
    const strong = await rec.step('Compress PDF: strong, lowest quality', 'chain', async () => {
      await page.locator('#cq').fill('25');
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 120_000 });
      await expect(tool(page).locator('.msg.ok')).toHaveText(DONE);
      return rec.download(() => page.getByRole('button', { name: 'Save compressed PDF' }).click());
    });
    rec.note(`Compress PDF on 3 photos: ${imgs.bytes.length} B → lossless ${lossless.bytes.length} B, strong at quality 25 ${strong.bytes.length} B`);
    expect((await pdfInfo(lossless.bytes)).pages).toBe(3);
    expect((await pdfInfo(strong.bytes)).pages).toBe(3);
    expect(lossless.bytes.length).toBeLessThanOrEqual(imgs.bytes.length);
    expect(strong.bytes.length).toBeLessThan(imgs.bytes.length);
    await rec.shots('chain1 compress pdf');

    // 6. Merge with the 12-page text PDF.
    const merged = await rec.step('Merge with a text PDF', 'chain', async () => {
      await page.goto('/pdf/merge-pdf');
      await dropped(page, [strong.path, made('handbook-12-pages.pdf')]);
      await expect(stat(page, 'Files')).toContainText('2');
      return rec.download(() => page.getByRole('button', { name: 'Merge and save' }).click());
    });
    expect(merged.name).toBe('merged.pdf');
    expect((await pdfInfo(merged.bytes)).pages).toBe(15);

    // 7. Organize: handbook page 1 to the front, rotate the third photo, delete the last page.
    const org = await rec.step('Organize: reorder, rotate, delete', 'chain', async () => {
      await page.goto('/pdf/organize-pdf-pages');
      await dropped(page, merged.path);
      await expect(page.getByRole('heading', { name: '15 pages' })).toBeVisible({ timeout: 60_000 });
      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Move page 4 left' }).click();
      await page.getByRole('button', { name: 'Rotate page 3' }).click();
      await page.getByRole('button', { name: 'Delete page 15' }).click();
      await expect(stat(page, 'Kept')).toContainText('14');
      await expect(stat(page, 'Deleted')).toContainText('1');
      return rec.download(() => page.getByRole('button', { name: 'Save PDF' }).click());
    });
    expect(org.name).toBe('merged-organized.pdf');
    const oi = await pdfInfo(org.bytes), ot = await pdfText(org.bytes);
    expect(oi.pages).toBe(14);
    expect(oi.rotations[3]).toBe(90); // the third photo, now page 4
    expect(ot[0]).toContain('Section 1. Travel and expenses policy');
    expect(ot[1]).toBe(''); // a photo page
    expect(ot.at(-1)).toContain('Section 11.');
    await rec.shots('chain1 organize');

    // 8. Split: handbook pages 1–4 and one photo (H1, P1, H2, H3, H4).
    const split = await rec.step('Split: pages 1-2, 5-7', 'chain', async () => {
      await page.goto('/pdf/split-or-extract-pages');
      await dropped(page, org.path);
      await expect(stat(page, 'Pages in file')).toContainText('14');
      await page.getByLabel('Pages').fill('1-2, 5-7');
      await expect(stat(page, 'Selected')).toContainText('5');
      return rec.download(() => page.getByRole('button', { name: 'Extract and save' }).click());
    });
    expect(split.name).toBe('merged-organized-pages.pdf');
    const st = await pdfText(split.bytes);
    expect(st.map(t => t.slice(0, 11))).toEqual(['Section 1. ', '', 'Section 2. ', 'Section 3. ', 'Section 4. ']);

    // 9. Sign page 1 with a typed name.
    const signed = await rec.step('Sign: typed name on page 1', 'chain', async () => {
      await page.goto('/pdf/sign-pdf');
      await dropped(page, split.path);
      await expect(page.getByText('5 pages · drop another to replace')).toBeVisible();
      await page.getByRole('button', { name: 'Type' }).click();
      await page.getByRole('textbox', { name: 'Your name' }).fill('Alex Morgan');
      await expect(page.locator('canvas.sigpv')).toBeVisible();
      return rec.download(() => page.getByRole('button', { name: 'Sign and save' }).click());
    });
    expect(signed.name).toBe('merged-organized-pages-signed.pdf');
    expect((await pdfInfo(signed.bytes)).pages).toBe(5);

    // 10. Redact a phrase that is only on handbook page 3 (page 4 here).
    const red = await rec.step('Redact the phrase "4.2 million"', 'chain', async () => {
      await page.goto('/pdf/redact-pdf');
      await dropped(page, signed.path);
      await expect(page.getByText('Page 1 of 5')).toBeVisible();
      await page.locator('#rds').fill('4.2 million');
      await page.getByRole('button', { name: 'Mark all' }).click();
      await expect(stat(page, 'Pages affected')).toContainText('1');
      return rec.download(() => page.getByRole('button', { name: 'Apply redactions and save' }).click());
    });
    expect(red.name).toBe('merged-organized-pages-signed-redacted.pdf');
    const all = await pdfAllText(red.bytes);
    expect(all).not.toContain('4.2million');
    expect(all).not.toContain('falconbudgetis');
    await rec.shots('chain1 redact');

    // 11. PDF to text: the kept text is there, the redacted phrase is not.
    const md = await rec.step('PDF to text: save .md', 'chain', async () => {
      await page.goto('/pdf/pdf-to-text-or-markdown');
      await dropped(page, red.path);
      await expect(page.locator('.out')).toContainText('Section 1. Travel and expenses policy', { timeout: 60_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save .md' }).click());
    });
    const text = md.bytes.toString('utf8');
    expect(md.name).toBe('merged-organized-pages-signed-redacted.md');
    expect(text).toContain('900 dirhams in Dubai');
    expect(text).not.toContain('4.2 million');

    // 12–13. Search your files, then the prompt with sources.
    await rec.step('Search your files and copy the prompt with sources', 'chain', async () => {
      await page.goto('/featured/search-your-files');
      await dropped(page, md.path);
      await expect(page.locator('.files')).toContainText(md.name);
      await page.getByRole('textbox', { name: 'Question' }).fill('What is the hotel nightly cap in Dubai?');
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await expect(page.locator('.fl.hit').first()).toContainText('900 dirhams');
      await expect(page.locator('.fl.hit').first()).toContainText(`[1] ${md.name}`);
      await page.getByRole('button', { name: 'Copy prompt' }).first().click(); // two since 12-18: the one by the passage count
    });
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toContain('What is the hotel nightly cap in Dubai?');
    expect(prompt).toContain('[1]');
    expect(prompt).toContain(md.name);
    expect(prompt).toContain('900 dirhams');
    expect(prompt).not.toContain('4.2 million');
    await rec.shots('chain1 search and prompt');
  });

  test('Chain 2: scanned PDF → OCR (English, Arabic) → word counter → PII redactor', async ({ page, rec, context }) => {
    test.setTimeout(600_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    // 1. OCR the 2-page English scan and save the text.
    const en = await rec.step('OCR: English scan (2 pages)', 'chain', async () => {
      await page.goto('/pdf/ocr-image-or-scan-to-text');
      await dropped(page, made('scanned-en.pdf'));
      await expect(stat(page, 'Pages')).toContainText('2', { timeout: 300_000 });
      await expect(page.locator('.out')).toContainText('Invoice', { timeout: 300_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save .txt' }).click());
    });
    expect(en.name).toBe('scanned-en-text.txt');
    const enText = en.bytes.toString('utf8');
    for (const w of ['Invoice 2031', 'Harbour Supplies', 'accounts@harbour.example', '+971 4 555 0199', '4111 1111 1111 1111', 'Delivery note', 'Omar Haddad']) expect(enText).toContain(w);
    const conf = Number((await stat(page, 'Confidence').locator('b').textContent())!.replace('%', ''));
    rec.note(`OCR English scan: ${enText.split(/\s+/).filter(Boolean).length} words, confidence ${conf}%`);
    expect(conf).toBeGreaterThanOrEqual(70);
    await rec.shots('chain2 ocr english');

    // 2. OCR the Arabic scan with Arabic only.
    const ar = await rec.step('OCR: Arabic scan', 'chain', async () => {
      await page.getByRole('button', { name: 'Arabic', exact: true }).click();
      await page.getByRole('button', { name: 'English', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Arabic', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: 'English', exact: true })).toHaveAttribute('aria-pressed', 'false');
      await dropped(page, made('scanned-ar.pdf'));
      await expect(page.getByText('scanned-ar.pdf')).toBeVisible();
      await expect(page.locator('.out')).toContainText('فاتورة', { timeout: 300_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save .txt' }).click());
    });
    const arText = ar.bytes.toString('utf8');
    for (const w of ['فاتورة', 'المستودع', 'مارس', 'الدفع']) expect(arText).toContain(w);
    await rec.shots('chain2 ocr arabic');

    // 3. Word counter on both texts.
    const counts = async (t: string) => {
      // Counting runs in a worker (group 1), so clear first: otherwise the previous text's count can be read.
      await page.getByRole('textbox', { name: 'Text' }).fill('');
      await expect(stat(page, 'Words').locator('b')).toHaveText('0');
      await page.getByRole('textbox', { name: 'Text' }).fill(t);
      await expect(stat(page, 'Words').locator('b')).not.toHaveText('0');
      return Object.fromEntries(await Promise.all(['Words', 'Sentences', 'Paragraphs'].map(async k => [k, Number((await stat(page, k).locator('b').first().textContent())!.replace(/,/g, ''))])));
    };
    const wc = await rec.step('Word counter: OCR text, English and Arabic', 'chain', async () => {
      await page.goto('/text/word-and-character-counter');
      const e = await counts(enText);
      const a = await counts(arText);
      return { e, a };
    });
    rec.note(`Word counter: English OCR ${JSON.stringify(wc.e)}, Arabic OCR ${JSON.stringify(wc.a)}`);
    expect(wc.e.Words).toBeGreaterThan(60);
    expect(wc.e.Words).toBeLessThan(120);
    expect(wc.a.Words).toBeGreaterThan(15);
    expect(wc.a.Words).toBeLessThan(40);
    await rec.shots('chain2 word counter');

    // 4. PII redactor on the English text.
    await rec.step('PII redactor: OCR text', 'chain', async () => {
      await page.goto('/ai/pii-and-secret-redactor');
      await page.getByLabel('Your text').fill(enText);
      await expect(page.getByLabel('Redacted text')).toContainText('[EMAIL_1]');
      await page.getByRole('button', { name: 'Copy' }).click();
    });
    const safe = await page.evaluate(() => navigator.clipboard.readText());
    expect(safe).not.toContain('accounts@harbour.example');
    expect(safe).not.toContain('555 0199');
    expect(safe).not.toContain('4111 1111 1111 1111');
    expect(safe).toMatch(/\[EMAIL_1\]/);
    expect(safe).toMatch(/\[CARD_1\]/);
    expect(safe).toMatch(/\[PHONE_1\]/);
    expect(safe).toContain('Invoice 2031'); // an invoice number is not personal data
    expect(Number(await stat(page, 'Emails').locator('b').textContent())).toBe(1);
    expect(Number(await stat(page, 'Card numbers').locator('b').textContent())).toBe(1);
    expect(Number(await stat(page, 'Phone numbers').locator('b').textContent())).toBe(1);
    // Names are not found yet (the tool says so on the page); recorded, not asserted as found.
    rec.note(`PII redactor on OCR text: person name "Omar Haddad" ${safe.includes('Omar Haddad') ? 'is left in, as the page says (names are not found yet)' : 'was redacted'}`);
    await rec.shots('chain2 pii redactor');
  });

  test('Chain 3: XLSX → Excel to CSV → cleaner → join → anonymise → split → merge back → JSON ↔ CSV → row-count checks', async ({ page, rec }) => {
    test.setTimeout(600_000);
    // The expected rows, worked out here from the source CSV (OurAirports, public domain), not from the app.
    const src = airportRows() as string[][];
    const h = src[0]!, ci = (c: string) => h.indexOf(c);
    const want = src.slice(1).filter(r => XLSX_COUNTRIES.includes(r[ci('iso_country')]!)).map(r => (AIRPORT_COLS as string[]).map(c => r[ci(c)]!.trim()));
    const uniq = [...new Set(want.map(r => JSON.stringify(r)))].map(s => JSON.parse(s) as string[]);
    const N = uniq.length;
    const byCountry = Object.fromEntries(XLSX_COUNTRIES.map((c: string) => [c, uniq.filter(r => r[4] === c).length]));
    const types = parseCsv(fs.readFileSync(made('airport-types.csv'), 'utf8')).slice(1).map(r => r[0]);
    const matched = uniq.filter(r => types.includes(r[1]!)).length;
    const counts: [string, number][] = [];
    // The 20,000-row public sample holds only some of the three countries' airports; split into the ones present.
    const present = (XLSX_COUNTRIES as string[]).filter(c => byCountry[c]! > 0);
    rec.note(`Workbook rows by country: ${JSON.stringify(byCountry)}`);
    const body = (b: Buffer) => parseCsv(b.toString('utf8').replace(/^﻿/, '')).filter(r => r.some(c => c !== ''));

    // 1. Excel to CSV: the Airports sheet.
    const x = await rec.step('Excel to CSV: Airports sheet', 'chain', async () => {
      await page.goto('/data/excel-csv');
      await dropped(page, made('airports-ae-in-om.xlsx'));
      await page.getByRole('button', { name: 'Airports', exact: true }).click();
      await expect(tool(page).locator('.tag').first()).toHaveText(`${want.length.toLocaleString('en')} rows`);
      return rec.download(() => page.getByRole('button', { name: 'Save CSV' }).click());
    });
    expect(x.name).toBe('Airports.csv');
    const xr = body(x.bytes);
    expect(xr[0]).toEqual(AIRPORT_COLS);
    counts.push(['Excel to CSV', xr.length - 1]);
    expect(xr.length - 1).toBe(want.length);
    await rec.shots('chain3 excel to csv');

    // 2. CSV cleaner: trim, remove duplicates and empty rows.
    const c = await rec.step('CSV cleaner: trim, dedupe, empty rows', 'chain', async () => {
      await page.goto('/data/csv-viewer-and-cleaner');
      await dropped(page, x.path);
      await expect(tool(page).getByRole('heading', { name: 'Airports.csv' })).toBeVisible();
      await expect(tool(page).locator('.tag').first()).toHaveText(`${N.toLocaleString('en')} rows`);
      return rec.download(() => page.getByRole('button', { name: 'Save CSV' }).click());
    });
    const cr = body(c.bytes);
    counts.push(['CSV cleaner', cr.length - 1]);
    expect(cr.length - 1).toBe(N);
    expect(cr.slice(1).map(r => JSON.stringify(r)).sort()).toEqual(uniq.map(r => JSON.stringify(r.map(String))).sort());

    // 3. Join with the airport types (key: type), keeping every main row.
    const j = await rec.step('Join with a second CSV on type', 'chain', async () => {
      await page.goto('/data/join-two-csvs');
      await page.getByLabel('Main file: file').setInputFiles(c.path);
      await page.getByLabel('Lookup file: file').setInputFiles(made('airport-types.csv'));
      await page.locator('#kL').selectOption('type');
      await page.locator('#kR').selectOption('type');
      await expect(stat(page, 'Main rows').locator('b')).toHaveText(N.toLocaleString('en'));
      return rec.download(() => page.getByRole('button', { name: 'Save CSV' }).click());
    });
    expect(Number((await stat(page, 'Matched').locator('b').textContent())!.replace(/,/g, ''))).toBe(matched);
    const jr = body(j.bytes);
    expect(jr[0]).toEqual([...AIRPORT_COLS, 'label', 'world_count']);
    counts.push(['Join', jr.length - 1]);
    expect(jr.length - 1).toBe(N);
    expect(jr.find(r => r[1] === 'heliport')?.slice(8)).toEqual(['Heliport', '23338']);
    await rec.shots('chain3 join');

    // 4. Anonymise: hash the ident, pseudonym for the name, remove the town.
    const a = await rec.step('Anonymise: hash, pseudonym, remove', 'chain', async () => {
      await page.goto('/data/anonymise-a-csv');
      await page.getByLabel('Data: file').setInputFiles(j.path);
      await page.getByLabel('ident', { exact: true }).selectOption('hash');
      await page.getByLabel('name', { exact: true }).selectOption('pseudo');
      await page.getByLabel('municipality', { exact: true }).selectOption('drop');
      await expect(page.getByRole('region', { name: 'Anonymised table' })).not.toContainText(jr[1]![2]!);
      return rec.download(() => page.getByRole('button', { name: 'Save CSV' }).click());
    });
    const ar = body(a.bytes);
    expect(ar[0]).toEqual(['ident', 'type', 'name', 'elevation_ft', 'iso_country', 'iso_region', 'iata_code', 'label', 'world_count']);
    counts.push(['Anonymise', ar.length - 1]);
    expect(ar.length - 1).toBe(N);
    const realNames = new Set(jr.slice(1).map(r => r[2]));
    expect(ar.slice(1).filter(r => realNames.has(r[2]!))).toEqual([]);
    expect(ar.slice(1).filter(r => !/^[0-9a-f]{8,}$/.test(r[0]!))).toEqual([]);
    // The same name gets the same pseudonym.
    const pairs = new Map<string, Set<string>>();
    jr.slice(1).forEach((r, i) => { const s = pairs.get(r[2]!) ?? new Set(); s.add(ar[i + 1]![2]!); pairs.set(r[2]!, s); });
    expect([...pairs.values()].filter(s => s.size !== 1)).toEqual([]);
    await rec.shots('chain3 anonymise');

    // 5. Split by country.
    const parts = await rec.step('Split by column value (country)', 'chain', async () => {
      await page.goto('/data/split-a-large-csv');
      await dropped(page, a.path);
      await expect(page.getByText('anonymised.csv', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'By column value' }).click();
      await page.locator('#spC').selectOption('iso_country');
      await expect(tool(page).getByRole('heading', { name: `${present.length} ${present.length === 1 ? 'part' : 'parts'}`, exact: true })).toBeVisible();
      const out = [];
      for (const cc of present) out.push(await rec.download(() => page.getByRole('button', { name: `Save anonymised-${cc}.csv` }).click()));
      return out;
    });
    for (const [i, cc] of present.entries()) {
      const pr = body(parts[i]!.bytes);
      expect(pr[0]).toEqual(ar[0]);
      expect(pr.length - 1).toBe(byCountry[cc]);
      expect(pr.slice(1).every(r => r[4] === cc)).toBe(true);
    }
    counts.push([`Split (sum of ${present.length} parts)`, parts.reduce((n, p) => n + body(p.bytes).length - 1, 0)]);
    await rec.shots('chain3 split');

    // 6. Merge the parts back, without the source column.
    const m = await rec.step('Merge the parts back', 'chain', async () => {
      await page.goto('/data/merge-csv-files');
      // The page opens with 3 sample files; your files replace them, they are not added to them (Sebin, 2026-12-13).
      await expect(stat(page, 'Files').locator('b')).toHaveText('3');
      await expect(page.getByText('These are 3 sample files. Your files replace them.')).toBeVisible();
      await dropped(page, parts.map(p => p.path));
      await expect(page.getByText('These are 3 sample files.')).toHaveCount(0);
      for (const n of ['jan.csv', 'feb.csv', 'mar.csv']) await expect(tool(page).getByText(n, { exact: true })).toHaveCount(0);
      await expect(stat(page, 'Files').locator('b')).toHaveText(String(present.length));
      await page.getByLabel('Add a source file column').uncheck();
      await expect(stat(page, 'Rows').locator('b')).toHaveText(N.toLocaleString('en'));
      return rec.download(() => page.getByRole('button', { name: 'Save merged CSV' }).click());
    });
    const mr = body(m.bytes);
    expect(mr[0]).toEqual(ar[0]);
    counts.push(['Merge back', mr.length - 1]);
    expect(mr.slice(1).map(r => JSON.stringify(r)).sort()).toEqual(ar.slice(1).map(r => JSON.stringify(r)).sort());

    // 7. CSV → JSON → CSV.
    const csvText = m.bytes.toString('utf8').replace(/^﻿/, '');
    const js = await rec.step('CSV → JSON', 'chain', async () => {
      await page.goto('/data/json-csv');
      await page.getByRole('button', { name: 'CSV → JSON' }).click();
      await setText(page.locator('#ji2'), csvText);
      await expect(page.getByLabel('JSON result')).toContainText('"iso_country"');
      return rec.download(() => page.getByRole('button', { name: 'Save', exact: true }).click());
    });
    const arr = JSON.parse(js.bytes.toString('utf8')) as Record<string, unknown>[];
    counts.push(['CSV → JSON (objects)', arr.length]);
    expect(arr.length).toBe(N);
    const back = await rec.step('JSON → CSV', 'chain', async () => {
      await page.getByRole('button', { name: 'JSON → CSV' }).click();
      await setText(page.locator('#ji2'), js.bytes.toString('utf8'));
      await expect(page.getByRole('region', { name: 'CSV result' })).toBeVisible();
      return rec.download(() => page.getByRole('button', { name: 'Save', exact: true }).click());
    });
    const br = body(back.bytes);
    counts.push(['JSON → CSV', br.length - 1]);
    expect(br[0]).toEqual(mr[0]);
    expect(br.length - 1).toBe(N);
    // Values that look like numbers are typed in JSON (Detect numbers is on by default); the round trip must keep the text.
    const changed = br.slice(1).flatMap((r, i) => r.map((v, k) => (v !== mr[i + 1]![k] ? `${mr[0]![k]}: "${mr[i + 1]![k]}" → "${v}"` : ''))).filter(Boolean);
    rec.note(`JSON ↔ CSV round trip: ${changed.length} cells changed${changed.length ? ` (first: ${changed.slice(0, 5).join('; ')})` : ''}`);
    expect(changed).toEqual([]);
    await rec.shots('chain3 json csv');

    // 8. The recipe: every step keeps the same rows.
    rec.note(`Row counts (expected ${N} from the source CSV): ${counts.map(([k, v]) => `${k} ${v}`).join(', ')}`);
    expect(counts.filter(([, v]) => v !== N)).toEqual([]);
  });

  test('Chain 4: survey CSV → NPS, CSAT, CES → feedback analyser → Ask with sources', async ({ page, rec, context }) => {
    test.setTimeout(600_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const file = made('survey-2026-03.csv');
    const rows = parseCsv(fs.readFileSync(file, 'utf8')).slice(1).filter(r => r.length > 1);
    // Expected scores worked out here, by the standard definitions (NPS: % 9–10 minus % 0–6; CSAT: % 4–5; CES: % 5–7,
    // the tool's "agree it was easy" convention; this fixture's effort column runs the other way, see the report).
    const col = (i: number) => rows.map(r => Number(r[i]));
    const share = (v: number[], f: (x: number) => boolean) => v.filter(f).length / v.length;
    const npsV = col(3), csatV = col(4), cesV = col(5);
    const want = {
      nps: Math.round(100 * (share(npsV, x => x >= 9) - share(npsV, x => x <= 6))),
      csat: Math.round(100 * share(csatV, x => x >= 4)),
      ces: Math.round(100 * share(cesV, x => x >= 5)),
    };
    const fmtN = (x: number) => (x > 0 ? '+' : '') + x;

    const got = await rec.step('NPS, CSAT and CES from the survey export, split by region', 'chain', async () => {
      await page.goto('/research/nps-csat-and-ces-calculator');
      await dropped(page, file);
      await expect(page.getByText('survey-2026-03.csv')).toBeVisible();
      await expect(page.locator('#nc')).toHaveValue('3'); // recommend_0_10 picked from its name
      await expect(page.locator('#ns')).toHaveValue('2'); // split by region
      const read = async () => ({ h: await tool(page).locator('h2').first().textContent(), tag: await tool(page).locator('.tag').first().textContent() });
      const nps = await read();
      await page.locator('#nm').selectOption('csat'); await page.locator('#nc').selectOption('4');
      const csat = await read();
      await page.locator('#nm').selectOption('ces'); await page.locator('#nc').selectOption('5');
      const ces = await read();
      const regions = await tool(page).locator('tbody tr td:first-child').allTextContents();
      return { nps, csat, ces, regions };
    });
    rec.note(`Survey (240 rows): ${got.nps.h}, ${got.csat.h}, ${got.ces.h}; expected NPS ${fmtN(want.nps)}, CSAT ${want.csat}%, CES ${want.ces}%`);
    expect(got.nps.h).toBe(`NPS ${fmtN(want.nps)}`);
    expect(got.nps.tag).toBe('240 responses');
    expect(got.csat.h).toBe(`CSAT ${want.csat}%`);
    expect(got.ces.h).toBe(`CES ${want.ces}%`);
    expect(got.regions.sort()).toEqual(['Abu Dhabi', 'Dubai', 'Mumbai', 'Sharjah']);
    await rec.shots('chain4 nps csat ces');

    // Feedback analyser on the same file: comments by sentiment and theme, then the negative ones to Search your files.
    const nonEmpty = rows.filter(r => (r[6] ?? '').trim()).length;
    const fa = await rec.step('Feedback analyser: comments, sentiment, themes', 'chain', async () => {
      await page.goto('/research/feedback-and-review-analyser');
      await dropped(page, file);
      await expect(page.getByText('survey-2026-03.csv')).toBeVisible();
      await expect(page.locator('#tc')).toHaveValue('6');
      await expect(stat(page, 'Comments').locator('b')).toHaveText(String(nonEmpty), { timeout: 60_000 });
      const n = async (k: string) => Number(await stat(page, k).locator('b').textContent());
      return { p: await n('Positive'), ng: await n('Negative'), u: await n('Unsure'), themes: await tool(page).locator('tbody tr').count() };
    });
    rec.note(`Feedback analyser: ${nonEmpty} comments → ${fa.p} positive, ${fa.ng} negative, ${fa.u} unsure, ${fa.themes} themes`);
    expect(fa.p + fa.ng + fa.u).toBe(nonEmpty);
    expect(fa.p).toBeGreaterThan(0);
    expect(fa.ng).toBeGreaterThan(0);
    expect(fa.themes).toBeGreaterThan(1);
    // "Delivery was late twice this month." and "Refund took weeks." carry no sentiment words; they may be Unsure.
    const late = tool(page).locator('.fl.cmt').filter({ hasText: 'Support took three days to answer.' }).first();
    rec.note(`"Support took three days to answer." was labelled ${await late.locator('.pill').textContent()}`);
    await rec.shots('chain4 feedback analyser');

    // The meaning check (blink-8M, self-hosted) as a second vote.
    const fm = await rec.step('Feedback analyser: with the meaning check', 'chain', async () => {
      await page.getByLabel(/Meaning check/).check();
      await expect(page.getByLabel(/Meaning check/)).toBeEnabled({ timeout: 180_000 });
      await expect(tool(page).locator('.fl.cmt').first()).toContainText(/Meaning check: (Positive|Negative|Unsure)/, { timeout: 180_000 });
      const n = async (k: string) => Number(await stat(page, k).locator('b').textContent());
      return { p: await n('Positive'), ng: await n('Negative'), u: await n('Unsure') };
    });
    rec.note(`Feedback analyser with the meaning check: ${fm.p} positive, ${fm.ng} negative, ${fm.u} unsure`);
    expect(fm.p + fm.ng + fm.u).toBe(nonEmpty);
    await rec.shots('chain4 feedback analyser meaning');

    const negs: string[] = [];
    let q = '';
    await rec.step('Ask with sources: negative comments to Search your files', 'chain', async () => {
      await tool(page).getByRole('button', { name: 'Negative', exact: true }).click();
      negs.push(...await tool(page).locator('.fl.cmt p.sub').allTextContents());
      expect(negs.length).toBeGreaterThan(0);
      await page.getByRole('button', { name: 'Ask with sources' }).click();
      await expect(page).toHaveURL(/\/featured\/search-your-files/);
      await expect(page.locator('.files')).toContainText('survey-comments.csv', { timeout: 60_000 });
      // Ask about the words of the first negative comment, so keyword search has something to match.
      q = `What do customers say about ${negs[0]!.replace(/[.!?]+$/, '').toLowerCase()}?`;
      await page.getByRole('textbox', { name: 'Question' }).fill(q);
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await expect(page.locator('.fl.hit').first()).toContainText('[1] survey-comments.csv');
      await page.getByRole('button', { name: 'Copy prompt' }).last().click(); // two since 12-18: the one in the prompt box
    });
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toContain(q);
    expect(prompt).toContain('[1] survey-comments.csv');
    expect(prompt).toContain(negs[0]!);
    // Only the comments shown (Negative) were handed over.
    const handed = new Set(negs);
    for (const c of ['Fast delivery and friendly staff.', 'The app is easy to use.', 'Checkout was quick.']) if (!handed.has(c)) expect(prompt).not.toContain(c);
    rec.note(`Ask with sources prompt: ${prompt.length} characters`);
    await rec.shots('chain4 ask with sources');
  });

  test('Chain 5: resume .docx and PDF → ATS checker (keywords, then meaning) → bullet rewrite prompt', async ({ page, rec, context }) => {
    test.setTimeout(600_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const job = fs.readFileSync(made('job-description.txt'), 'utf8');
    const resumeInput = () => page.getByLabel(/: resume file$/);

    // Word files are a known gap (mammoth deferred): the tool must say so and keep the text box as it was.
    await rec.step('ATS: .docx resume is refused with a clear message', 'edge', async () => {
      await page.goto('/career/ats-and-resume-checker');
      await hydrated(page, 'input[type=file]');
      const before = await page.locator('#ar').inputValue();
      await resumeInput().setInputFiles(made('resume-alex-morgan.docx'));
      await expect(tool(page).locator('.msg.err')).toHaveText('Load a PDF, .txt or .md resume. Word files are not supported yet.');
      expect(await page.locator('#ar').inputValue()).toBe(before);
    });

    const kw = await rec.step('ATS: PDF resume against the job, keyword mode', 'chain', async () => {
      await resumeInput().setInputFiles(made('resume-alex-morgan.pdf'));
      await expect(page.locator('#ar')).toHaveValue(/Alex Morgan/);
      await expect(tool(page).locator('.msg').first()).toBeVisible();
      await setText(page.locator('#aj'), job);
      await expect(tool(page).locator('.big')).toBeVisible();
      return {
        parsed: await tool(page).locator('.msg').first().textContent(),
        score: Number(await tool(page).locator('.big').textContent()),
        verdict: await tool(page).locator('.pill').first().textContent(),
        hit: await tool(page).locator('.tag.hit').filter({ hasText: '✓' }).allTextContents(),
        miss: await tool(page).locator('.tag.miss').filter({ hasText: '✗' }).allTextContents(),
        coverage: await tool(page).locator('tbody tr').evaluateAll(rs => rs.map(r => [...r.querySelectorAll('td')].map(td => td.textContent ?? ''))),
      };
    });
    rec.note(`ATS keyword mode: ${kw.score}/100 (${kw.verdict}); parse: "${kw.parsed}"; hits ${kw.hit.join(' ')}; misses ${kw.miss.join(' ')}`);
    rec.note(`ATS coverage (keyword): ${kw.coverage.map(c => `${c[0]} → ${c[2]}`).join(' | ')}`);
    const resumeText = await page.locator('#ar').inputValue();
    for (const w of ['Alex Morgan', 'TypeScript', 'Playwright', 'WCAG 2.2', 'Helped with testing.']) expect(resumeText).toContain(w);
    expect(kw.score).toBeGreaterThan(0);
    expect(kw.score).toBeLessThanOrEqual(100);
    expect(kw.hit.join(' ')).toMatch(/typescript/i);
    expect(kw.hit.join(' ')).toMatch(/react/i);
    expect(kw.miss.join(' ')).toMatch(/kubernetes/i); // not on the resume
    expect(kw.hit.join(' ')).not.toMatch(/graphql|kubernetes/i);
    const req = (t: RegExp) => kw.coverage.find(c => t.test(c[0]!));
    // App bug 3: the requirement lost its leading number ("+ years of experience…").
    expect(req(/years of experience/)?.[0]).toBe('5+ years of experience with TypeScript and React');
    expect(req(/TypeScript and React/)?.[2]).toMatch(/Strong|Partial/);
    expect(req(/Playwright or Cypress/)?.[2]).toMatch(/Strong/);
    // "Nice to have" lines are not requirement lines (no requirement verb), so they never count against the score.
    expect(kw.coverage.some(c => /Nice to have/.test(c[0]!))).toBe(false);
    await rec.shots('chain5 ats keywords');

    const mn = await rec.step('ATS: meaning mode (blink-8M)', 'chain', async () => {
      await page.getByLabel(/Match requirements by meaning too/).check();
      await expect(tool(page).getByText(/each requirement matched to your closest line by shared words and skills, and by meaning/i)).toBeVisible({ timeout: 180_000 });
      return {
        score: Number(await tool(page).locator('.big').textContent()),
        coverage: await tool(page).locator('tbody tr').evaluateAll(rs => rs.map(r => [...r.querySelectorAll('td')].map(td => td.textContent ?? ''))),
      };
    });
    rec.note(`ATS meaning mode: ${mn.score}/100; coverage: ${mn.coverage.map(c => `${c[0]} → ${c[2]}`).join(' | ')}`);
    expect(mn.coverage.length).toBe(kw.coverage.length);
    // Meaning can only find more evidence, not less: no requirement drops from Strong or Partial to Missing.
    const rank = (m: string) => (/Strong/.test(m) ? 2 : /Partial/.test(m) ? 1 : 0);
    expect(mn.coverage.filter((c, i) => rank(c[2]!) < rank(kw.coverage[i]![2]!))).toEqual([]);
    await rec.shots('chain5 ats meaning');

    // The weakest bullet goes to the rewrite prompt.
    const flagged = await tool(page).locator('.bullet').filter({ hasText: 'Weak opening verb' }).filter({ hasText: 'No metric' }).evaluateAll(bs => bs.map(b => b.querySelector('div')?.textContent ?? ''));
    rec.note(`ATS bullets flagged weak verb + no metric: ${flagged.join(' | ')}`);
    expect(flagged).toContain('Helped with testing.');
    expect(flagged.join(' ')).not.toMatch(/2 million rows|40%/); // the strong, measured bullets are not flagged
    const weak = 'Helped with testing.';
    await rec.step('Bullet to the rewrite prompt', 'chain', async () => {
      await page.getByRole('button', { name: 'Rewrite bullets with a prompt' }).click();
      await expect(page).toHaveURL(/\/ai\/prompt-library/);
      await expect(page.getByRole('heading', { name: 'Resume bullet rewrite' })).toBeVisible();
      await page.locator('#v_role').fill('Senior Frontend Engineer');
      await page.locator('#v_bullet').fill(weak);
      await page.getByRole('button', { name: 'Copy prompt' }).click();
    });
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toContain('for a Senior Frontend Engineer role');
    expect(prompt).toContain('Helped with testing.');
    expect(prompt).not.toMatch(/\{\{|\}\}/);
    await rec.shots('chain5 bullet prompt');
  });
});
