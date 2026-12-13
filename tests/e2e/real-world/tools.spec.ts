// Every other public tool (Sebin, 2026-12-13): at least one real file, one edge case (empty, huge near the limit, wrong
// type, corrupt, non-English text) and one run at 390 px wide. Tools that a chain already runs on a real file say so and
// add their edge case and mobile run here.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { Page } from '@playwright/test';
import { dropped, expect, hydrated, setText, hasPhotoMetadata, large, made, OUT, pdfInfo, pdfText, stat, test, tool, web, type Recorder } from './helpers';

const EDGE = path.join(OUT, 'edge');
/** Small broken files made from the real ones: empty, cut short, or the wrong kind under a right-looking name. */
function edge(name: string, bytes: Buffer | string) {
  fs.mkdirSync(EDGE, { recursive: true });
  const p = path.join(EDGE, name);
  fs.writeFileSync(p, bytes);
  return p;
}
const cut = (file: string, keep: number) => fs.readFileSync(file).subarray(0, keep);

/** The message a tool shows for bad input: an error, a warning or an alert. A tool that shows none has failed silently. */
async function problem(page: Page, timeout = 60_000) {
  const m = tool(page).locator('.msg.err, .msg.warn, [role=alert]').first();
  await expect(m, 'the tool says what went wrong').toBeVisible({ timeout });
  return (await m.textContent())!.trim();
}
/** Opens the tool at 390 px, runs act, then checks nothing scrolls sideways and takes the 390/1280 screenshots. */
async function mobile(rec: Recorder, page: Page, route: string, name: string, act: () => Promise<void>) {
  await rec.step(`${name}: at 390 px`, 'mobile', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route);
    await act();
    expect(await rec.overflow(`${name} at 390`)).toEqual([]);
  });
  await rec.shots(name);
  expect(rec.r.overflow, 'nothing wider than the window').toEqual([]);
}
const noErrors = (rec: Recorder) => expect(rec.r.pageErrors, 'page errors').toEqual([]);

test.describe('images', () => {
  test('Image compressor: a real 4 MB-class photo, a 17 MB PNG near-real size, a cut-short JPEG, 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/image/image-compressor');
    const out = await rec.step('real: Hubble deep field JPEG to WebP', 'real', async () => {
      await dropped(page, web('hubble_deep_field.jpg'));
      await expect(page.getByText('hubble_deep_field.jpg')).toBeVisible();
      await expect(stat(page, 'Saved')).not.toContainText('–', { timeout: 60_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save image' }).click());
    });
    expect(out.bytes.length).toBeLessThan(fs.statSync(web('hubble_deep_field.jpg')).size);
    expect((await sharp(out.bytes).metadata()).format).toBe('webp');
    await rec.step('edge (huge): 16.9 MB PNG', 'edge', async () => {
      await dropped(page, large('photo-large.png'));
      await expect(page.getByText('photo-large.png')).toBeVisible();
      // Save is offered only once the result for this image is in (app bug 6).
      await expect(page.getByRole('button', { name: 'Save image' })).toBeEnabled({ timeout: 120_000 });
      rec.note(`Image compressor, 16.9 MB PNG: saved ${await stat(page, 'Saved').locator('b').textContent()}`);
    });
    await rec.step('edge (corrupt): JPEG cut to 20 KB', 'edge', async () => {
      await dropped(page, edge('cut-short.jpg', cut(web('hubble_deep_field.jpg'), 20_000)));
      rec.note(`Image compressor, cut-short JPEG: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/image/image-compressor', 'image compressor', async () => {
      await dropped(page, web('rocket.jpg'));
      await expect(stat(page, 'Saved')).not.toContainText('–', { timeout: 60_000 });
    });
    noErrors(rec);
  });

  test('Compress image to KB: a real photo to 100 KB (the chain does 200 KB), an empty file, 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/image/compress-image-to-kb');
    const out = await rec.step('real: Chelsea PNG to 100 KB', 'real', async () => {
      await dropped(page, web('chelsea.png'));
      await expect(page.getByText('chelsea.png')).toBeVisible();
      await page.getByRole('button', { name: '100 KB' }).click();
      await expect(tool(page).locator('.msg.ok')).toBeVisible({ timeout: 60_000 });
      rec.note(`Compress to KB, chelsea.png to 100 KB: "${await tool(page).locator('.msg.ok').textContent()}"`);
      return rec.download(() => page.getByRole('button', { name: 'Save image' }).click());
    });
    expect(out.bytes.length).toBeLessThanOrEqual(100 * 1024);
    await rec.step('edge (empty): 0-byte PNG', 'edge', async () => {
      await dropped(page, edge('empty.png', Buffer.alloc(0)));
      rec.note(`Compress to KB, empty PNG: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/image/compress-image-to-kb', 'compress image to kb', async () => {
      await dropped(page, web('coffee.png'));
      await expect(page.getByText('coffee.png')).toBeVisible();
    });
    noErrors(rec);
  });

  test('Image converter: a real PNG to every format, a text file named .jpg, 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/image/image-converter');
    const out = await rec.step('real: coffee.png, save as JPEG', 'real', async () => {
      await dropped(page, web('coffee.png'));
      await expect(page.getByText('coffee.png')).toBeVisible();
      await expect(page.locator('tbody tr td:first-child b')).toContainText(['WebP', 'JPEG', 'PNG']);
      return rec.download(() => page.getByRole('button', { name: 'Save as JPEG' }).click());
    });
    expect(out.name).toBe('coffee.jpg');
    expect((await sharp(out.bytes).metadata()).format).toBe('jpeg');
    await rec.step('edge (wrong type): text saved as .jpg', 'edge', async () => {
      await dropped(page, edge('notes.jpg', 'This is a text file, not a photo.\n'));
      rec.note(`Image converter, text named .jpg: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/image/image-converter', 'image converter', async () => {
      await dropped(page, web('rocket.jpg'));
      await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 60_000 });
    });
    noErrors(rec);
  });

  test('Resize and crop: a real photo halved, a 16.9 MB PNG, 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/image/resize-and-crop');
    const meta = await sharp(web('rocket.jpg')).metadata();
    const out = await rec.step('real: rocket.jpg at 50%', 'real', async () => {
      await dropped(page, web('rocket.jpg'));
      await expect(page.getByLabel('Width')).toHaveValue(String(meta.width));
      await page.getByRole('button', { name: '50%' }).click();
      await expect(page.getByLabel('Width')).toHaveValue(String(Math.round(meta.width! / 2)));
      return rec.download(() => page.getByRole('button', { name: 'Save', exact: true }).click());
    });
    const m2 = await sharp(out.bytes).metadata();
    expect(m2.width).toBe(Math.round(meta.width! / 2));
    expect(Math.abs(m2.height! - meta.height! / 2)).toBeLessThanOrEqual(1);
    await rec.step('edge (huge): 16.9 MB PNG to 1080 wide', 'edge', async () => {
      const big = await sharp(large('photo-large.png')).metadata();
      await dropped(page, large('photo-large.png'));
      await expect(page.getByLabel('Width')).toHaveValue(String(big.width), { timeout: 60_000 });
      await page.getByRole('button', { name: '1080 wide' }).click();
      const o = await rec.download(() => page.getByRole('button', { name: 'Save', exact: true }).click());
      expect((await sharp(o.bytes).metadata()).width).toBe(1080);
    });
    await mobile(rec, page, '/image/resize-and-crop', 'resize and crop', async () => {
      await dropped(page, web('chelsea.png'));
      await expect(page.getByLabel('Width')).toHaveValue(String((await sharp(web('chelsea.png')).metadata()).width));
    });
    noErrors(rec);
  });

  test('Remove EXIF: a real photo with GPS, a cut-short JPEG, 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    expect(hasPhotoMetadata(fs.readFileSync(made('rocket-with-gps.jpg')))).toBe(true);
    await page.goto('/image/remove-exif-and-location');
    const out = await rec.step('real: rocket-with-gps.jpg', 'real', async () => {
      await dropped(page, made('rocket-with-gps.jpg'));
      await expect(page.getByText('rocket-with-gps.jpg')).toBeVisible();
      await expect(tool(page)).toContainText(/GPS|location/i);
      return rec.download(() => page.getByRole('button', { name: 'Save clean copy' }).click());
    });
    expect(hasPhotoMetadata(out.bytes)).toBe(false);
    await rec.step('edge (corrupt): JPEG cut to 3 KB', 'edge', async () => {
      await dropped(page, edge('cut-short-gps.jpg', cut(made('rocket-with-gps.jpg'), 3000)));
      rec.note(`Remove EXIF, cut-short JPEG: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/image/remove-exif-and-location', 'remove exif', async () => {
      await dropped(page, made('chelsea-with-gps.jpg'));
      await expect(page.getByText('chelsea-with-gps.jpg')).toBeVisible();
    });
    noErrors(rec);
  });

  test('Blur and redact: real photo in chain 1; an empty file; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 blurs and redacts coffee-with-gps.jpg.');
    await page.goto('/image/blur-and-redact-an-image');
    await rec.step('edge (empty): 0-byte JPEG', 'edge', async () => {
      await dropped(page, edge('empty.jpg', Buffer.alloc(0)));
      rec.note(`Blur and redact, empty JPEG: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/image/blur-and-redact-an-image', 'blur and redact', async () => {
      await dropped(page, web('coffee.png'));
      await expect(page.getByText('coffee.png')).toBeVisible();
    });
    noErrors(rec);
  });
});

test.describe('PDF', () => {
  const pdfMobile = (rec: Recorder, page: Page, route: string, name: string) =>
    mobile(rec, page, route, name, async () => {
      await dropped(page, made('handbook-12-pages.pdf'));
      await expect(tool(page)).toContainText('handbook-12-pages.pdf', { timeout: 60_000 });
    });

  test('Compress PDF: a real 12-page handbook, the 61 MB scan pile, a cut-short PDF, 390 px', async ({ page, rec }) => {
    test.setTimeout(900_000);
    rec.note('Real file: chain 1 also compresses the 3-photo PDF lossless and strong.');
    await page.goto('/pdf/compress-pdf');
    const out = await rec.step('real: handbook-12-pages.pdf, lossless', 'real', async () => {
      await dropped(page, made('handbook-12-pages.pdf'));
      await expect(tool(page)).toContainText('handbook-12-pages.pdf');
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 120_000 });
      rec.note(`Compress PDF, handbook lossless: "${await tool(page).locator('.msg').first().textContent()}"`);
      return rec.download(() => page.getByRole('button', { name: 'Save compressed PDF' }).click());
    });
    expect((await pdfInfo(out.bytes)).pages).toBe(12);
    await rec.step('edge (huge): 61 MB scanned PDF, lossless', 'edge', async () => {
      await dropped(page, large('scan-pile-large.pdf'));
      await expect(tool(page)).toContainText('scan-pile-large.pdf', { timeout: 60_000 });
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 400_000 });
      rec.note(`Compress PDF, 61 MB scan pile lossless: "${await tool(page).locator('.msg').first().textContent()}", saved ${await stat(page, 'Saved').locator('b').textContent()}`);
    });
    const strong = await rec.step('edge (huge): 61 MB scanned PDF, Strong', 'edge', async () => {
      await page.getByRole('button', { name: 'Strong' }).click();
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 500_000 });
      rec.note(`Compress PDF, 61 MB scan pile Strong: "${await tool(page).locator('.msg').first().textContent()}", saved ${await stat(page, 'Saved').locator('b').textContent()}`);
      return rec.download(() => page.getByRole('button', { name: 'Save compressed PDF' }).click());
    });
    expect((await pdfInfo(strong.bytes)).pages).toBe((await pdfInfo(fs.readFileSync(large('scan-pile-large.pdf')))).pages);
    await rec.step('edge (corrupt): PDF cut to 6 KB of its 25 KB', 'edge', async () => {
      await dropped(page, edge('cut-short.pdf', cut(made('handbook-12-pages.pdf'), 6_000)));
      await page.getByRole('button', { name: 'Compress', exact: true }).click().catch(() => {});
      rec.note(`Compress PDF, cut-short PDF: "${await problem(page)}"`);
    });
    await pdfMobile(rec, page, '/pdf/compress-pdf', 'compress pdf');
    noErrors(rec);
  });

  test('Merge PDF: real files in chain 1; a text file among PDFs; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 merges the compressed photo PDF with the 12-page handbook.');
    await page.goto('/pdf/merge-pdf');
    await rec.step('edge (wrong type): notes.txt dropped with a PDF', 'edge', async () => {
      await dropped(page, [made('handbook-12-pages.pdf'), edge('notes.txt', 'Meeting notes, not a PDF.\n')]);
      await expect(tool(page)).toContainText('handbook-12-pages.pdf');
      rec.note(`Merge PDF, a .txt among PDFs: "${await problem(page, 10_000)}"`);
    });
    await pdfMobile(rec, page, '/pdf/merge-pdf', 'merge pdf');
    noErrors(rec);
  });

  test('Split PDF: real file in chain 1; a cut-short PDF; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 extracts pages 1-2 and 5-7 from the organized PDF.');
    await page.goto('/pdf/split-or-extract-pages');
    await rec.step('edge (corrupt): PDF cut to 6 KB of its 25 KB', 'edge', async () => {
      await dropped(page, edge('cut-short.pdf', cut(made('handbook-12-pages.pdf'), 6_000)));
      rec.note(`Split PDF, cut-short PDF: "${await problem(page)}"`);
    });
    await pdfMobile(rec, page, '/pdf/split-or-extract-pages', 'split pdf');
    noErrors(rec);
  });

  test('Organize PDF: real file in chain 1; an empty PDF; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 reorders, rotates and deletes pages of the merged PDF.');
    await page.goto('/pdf/organize-pdf-pages');
    await rec.step('edge (empty): 0-byte PDF', 'edge', async () => {
      await dropped(page, edge('empty.pdf', Buffer.alloc(0)));
      rec.note(`Organize PDF, empty PDF: "${await problem(page)}"`);
    });
    await pdfMobile(rec, page, '/pdf/organize-pdf-pages', 'organize pdf');
    noErrors(rec);
  });

  test('Images to PDF: real photos in chain 1; a text file named .png among photos; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 turns three photos into a PDF.');
    await page.goto('/pdf/images-to-pdf');
    await rec.step('edge (wrong type): a .txt and a text file named .png among photos', 'edge', async () => {
      await dropped(page, [web('rocket.jpg'), edge('notes.txt', 'Meeting notes.\n'), edge('notes.png', 'Not a picture.\n')]);
      await expect(tool(page)).toContainText('rocket.jpg');
      await page.getByRole('button', { name: 'Create PDF' }).click();
      rec.note(`Images to PDF, a .txt and a fake .png: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/pdf/images-to-pdf', 'images to pdf', async () => {
      await dropped(page, [web('rocket.jpg'), web('chelsea.png')]);
      await expect(tool(page)).toContainText('chelsea.png');
    });
    noErrors(rec);
  });

  test('Sign PDF: real file in chain 1; a cut-short PDF; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 signs the split PDF with a typed signature.');
    await page.goto('/pdf/sign-pdf');
    await rec.step('edge (corrupt): PDF cut to 6 KB of its 25 KB', 'edge', async () => {
      await dropped(page, edge('cut-short.pdf', cut(made('handbook-12-pages.pdf'), 6_000)));
      rec.note(`Sign PDF, cut-short PDF: "${await problem(page)}"`);
    });
    await pdfMobile(rec, page, '/pdf/sign-pdf', 'sign pdf');
    noErrors(rec);
  });

  test('PDF to text: a real form PDF; a scanned PDF with no text layer; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/pdf/pdf-to-text-or-markdown');
    await rec.step('real: expense-claim-form.pdf', 'real', async () => {
      await dropped(page, made('expense-claim-form.pdf'));
      await expect(page.locator('.out')).not.toBeEmpty({ timeout: 60_000 });
      const want = (await pdfText(fs.readFileSync(made('expense-claim-form.pdf'))))[0]!.split(' ').slice(0, 3).join(' ');
      await expect(page.locator('.out')).toContainText(want.split(' ')[0]!);
      rec.note(`PDF to text, expense form: ${await stat(page, 'Words').locator('b').textContent()} words`);
    });
    await rec.step('edge (scanned): scanned-en.pdf has no text layer', 'edge', async () => {
      await dropped(page, made('scanned-en.pdf'));
      rec.note(`PDF to text, scanned PDF: "${await problem(page)}"`);
      await expect(page.getByRole('button', { name: 'Read it with OCR' })).toBeVisible();
    });
    await pdfMobile(rec, page, '/pdf/pdf-to-text-or-markdown', 'pdf to text');
    noErrors(rec);
  });

  test('Redact PDF: real file in chain 1; an empty PDF; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 1 redacts "4.2 million" from the signed PDF.');
    await page.goto('/pdf/redact-pdf');
    await rec.step('edge (empty): 0-byte PDF', 'edge', async () => {
      await dropped(page, edge('empty.pdf', Buffer.alloc(0)));
      rec.note(`Redact PDF, empty PDF: "${await problem(page)}"`);
    });
    await pdfMobile(rec, page, '/pdf/redact-pdf', 'redact pdf');
    noErrors(rec);
  });

  test('OCR: a real screenshot with text (scans in chain 2); a text file named .png; 390 px', async ({ page, rec }) => {
    test.setTimeout(400_000);
    await page.goto('/pdf/ocr-image-or-scan-to-text');
    await rec.step('real: screenshot-settings.png, English', 'real', async () => {
      await dropped(page, made('screenshot-settings.png'));
      await expect(stat(page, 'Words')).not.toContainText('–', { timeout: 300_000 });
      await expect(page.locator('.out')).toContainText(/settings/i);
      rec.note(`OCR, settings screenshot: ${await stat(page, 'Words').locator('b').textContent()} words, confidence ${await stat(page, 'Confidence').locator('b').textContent()}; starts "${(await page.locator('.out').textContent())!.slice(0, 80).replace(/\s+/g, ' ')}"`);
    });
    await rec.step('edge (wrong type): text named .png', 'edge', async () => {
      await dropped(page, edge('notes.png', 'Not a picture.\n'));
      rec.note(`OCR, fake .png: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/pdf/ocr-image-or-scan-to-text', 'ocr', async () => {
      await dropped(page, web('text.png'));
      await expect(stat(page, 'Words')).not.toContainText('–', { timeout: 300_000 });
    });
    noErrors(rec);
  });
});

/** A CSV of comments in Arabic and Hindi with made-up names and emails, built from the CC0 language samples. */
function intlCsv() {
  const ar = fs.readFileSync(web('ara-langdata.txt'), 'utf8').split('\n').filter(Boolean).slice(0, 20);
  const hi = fs.readFileSync(web('hin-langdata.txt'), 'utf8').split('\n').filter(Boolean).slice(0, 20);
  const names = ['مريم الحمادي', 'أحمد السويدي', 'प्रिया शर्मा', 'राहुल वर्मा'];
  const rows = [...ar, ...hi].map((c, i) => [`R${String(i + 1).padStart(3, '0')}`, names[i % 4]!, `user${i + 1}@example.com`, String(i % 11), `"${c.replace(/"/g, '""')}"`].join(','));
  return edge('comments-ar-hi.csv', ['response_id,name,email,recommend_0_10,comment', ...rows].join('\n') + '\n');
}

test.describe('data', () => {
  test('Excel to CSV: real workbook in chain 3; a cut-short XLSX; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 3 opens airports-ae-in-om.xlsx and saves the Airports sheet as CSV.');
    await page.goto('/data/excel-csv');
    await rec.step('edge (corrupt): XLSX cut to half', 'edge', async () => {
      const x = made('airports-ae-in-om.xlsx');
      await dropped(page, edge('cut-short.xlsx', cut(x, Math.floor(fs.statSync(x).size / 2))));
      rec.note(`Excel to CSV, cut-short XLSX: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/data/excel-csv', 'excel to csv', async () => {
      await dropped(page, made('airports-ae-in-om.xlsx'));
      await expect(page.getByText(/^airports-ae-in-om\.xlsx: 2 sheets$/)).toBeVisible({ timeout: 60_000 });
    });
    noErrors(rec);
  });

  test('CSV cleaner: real file in chain 3; the 48 MB airports CSV near the 50 MB limit; 390 px', async ({ page, rec }) => {
    test.setTimeout(600_000);
    rec.note('Real file: chain 3 cleans the CSV saved from the workbook.');
    await page.goto('/data/csv-viewer-and-cleaner');
    await rec.step('edge (huge): airports-48mb.csv (48.0 MB)', 'edge', async () => {
      await dropped(page, large('airports-48mb.csv'));
      await expect(tool(page)).toContainText('airports-48mb.csv', { timeout: 300_000 });
      await expect(stat(page, 'Columns')).toContainText('13', { timeout: 300_000 });
      rec.note(`CSV cleaner, 48 MB CSV: removed ${await stat(page, 'Removed').locator('b').textContent()}`);
    });
    await rec.step('edge (over the limit): two copies would be 96 MB, one 50.1 MB file', 'edge', async () => {
      const big = large('airports-48mb.csv');
      const over = edge('airports-over-limit.csv', Buffer.concat([fs.readFileSync(big), fs.readFileSync(big).subarray(0, 2_200_000)]));
      await dropped(page, over);
      rec.note(`CSV cleaner, ${(fs.statSync(over).size / 1048576).toFixed(1)} MB CSV: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/data/csv-viewer-and-cleaner', 'csv cleaner', async () => {
      await dropped(page, web('airport-codes-20k.csv'));
      await expect(stat(page, 'Columns')).toContainText('13', { timeout: 60_000 });
    });
    noErrors(rec);
  });

  test('JSON ↔ CSV: real data in chain 3; JSON cut short; Arabic keys and values; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 3 turns the merged CSV into JSON and back.');
    await page.goto('/data/json-csv');
    await rec.step('edge (corrupt): JSON cut short', 'edge', async () => {
      await setText(page.locator('#ji2'), '[{"ident":"OMAA","name":"Abu Dhabi Intl"},{"ident":"OMDB","na');
      rec.note(`JSON ↔ CSV, cut-short JSON: "${await problem(page)}"`);
    });
    await rec.step('edge (non-English): Arabic keys and values', 'edge', async () => {
      await setText(page.locator('#ji2'), JSON.stringify([{ 'المدينة': 'دبي', 'الرمز': 'DXB' }, { 'المدينة': 'أبوظبي', 'الرمز': 'AUH' }]));
      await expect(page.getByRole('region', { name: 'CSV result' })).toContainText('أبوظبي');
      await expect(page.getByRole('region', { name: 'CSV result' })).toContainText('المدينة');
    });
    await mobile(rec, page, '/data/json-csv', 'json csv', async () => {
      await page.getByRole('button', { name: 'CSV → JSON' }).click();
      await setText(page.locator('#ji2'), fs.readFileSync(web('co2-mm-mlo.csv'), 'utf8'));
      await expect(page.getByLabel('JSON result')).toContainText('"Decimal Date"');
    });
    noErrors(rec);
  });

  test('Merge CSV files: real files in chain 3; 48 MB + 2 MB over the 50 MB total; 390 px', async ({ page, rec }) => {
    test.setTimeout(400_000);
    rec.note('Real file: chain 3 merges the split country files back together.');
    await page.goto('/data/merge-csv-files');
    await rec.step('edge (huge): airports-48mb.csv plus airport-codes-20k.csv', 'edge', async () => {
      await dropped(page, [large('airports-48mb.csv'), web('airport-codes-20k.csv')]);
      rec.note(`Merge CSV files, 48 MB + 2 MB: "${await problem(page, 120_000)}"`);
    });
    await mobile(rec, page, '/data/merge-csv-files', 'merge csv', async () => {
      await dropped(page, [web('airport-codes-20k.csv'), web('type-counts.csv')]);
      await expect(tool(page)).toContainText('type-counts.csv');
    });
    noErrors(rec);
  });

  test('Split a large CSV: real file in chain 3; the 48 MB CSV by rows; 390 px', async ({ page, rec }) => {
    test.setTimeout(600_000);
    rec.note('Real file: chain 3 splits the anonymised CSV by country.');
    await page.goto('/data/split-a-large-csv');
    await rec.step('edge (huge): airports-48mb.csv, 100,000 rows per part', 'edge', async () => {
      await dropped(page, large('airports-48mb.csv'));
      await expect(stat(page, 'Rows')).not.toContainText('–', { timeout: 300_000 });
      await page.getByLabel('Rows per part').fill('100000');
      const parts = page.getByRole('list', { name: 'Parts' }).or(page.getByLabel('Parts')).first();
      await expect(parts).toBeVisible({ timeout: 120_000 });
      rec.note(`Split CSV, 48 MB: ${await stat(page, 'Rows').locator('b').textContent()} rows, ${await parts.getByRole('button', { name: /^Save / }).count()} parts at 100,000 rows`);
    });
    await mobile(rec, page, '/data/split-a-large-csv', 'split csv', async () => {
      await dropped(page, web('airport-codes-20k.csv'));
      await expect(stat(page, 'Rows')).not.toContainText('–', { timeout: 60_000 });
    });
    noErrors(rec);
  });

  test('Join two CSVs: real files in chain 3; an empty lookup file; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 3 joins the cleaned airports with airport-types.csv.');
    await page.goto('/data/join-two-csvs');
    await rec.step('edge (empty): 0-byte lookup CSV', 'edge', async () => {
      await hydrated(page);
      await page.getByLabel('Main file: file').setInputFiles(web('airport-codes-20k.csv'));
      await page.getByLabel('Lookup file: file').setInputFiles(edge('empty.csv', Buffer.alloc(0)));
      rec.note(`Join two CSVs, empty lookup file: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/data/join-two-csvs', 'join csv', async () => {
      await hydrated(page);
      await page.getByLabel('Main file: file').setInputFiles(web('airport-codes-20k.csv'));
      await page.getByLabel('Lookup file: file').setInputFiles(made('airport-types.csv'));
      await page.locator('#kL').selectOption('type');
      await page.locator('#kR').selectOption('type');
    });
    noErrors(rec);
  });

  test('Anonymise a CSV: real file in chain 3; Arabic and Hindi names; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 3 hashes, pseudonymises and drops columns of the joined airports.');
    await page.goto('/data/anonymise-a-csv');
    const out = await rec.step('edge (non-English): Arabic and Hindi names, pseudonyms', 'edge', async () => {
      await hydrated(page);
      await page.getByLabel('Data: file').setInputFiles(intlCsv());
      await page.getByLabel('name', { exact: true }).selectOption('pseudo');
      await page.getByLabel('email', { exact: true }).selectOption('hash');
      await expect(page.getByRole('region', { name: 'Anonymised table' })).not.toContainText('مريم الحمادي');
      return rec.download(() => page.getByRole('button', { name: 'Save CSV' }).click());
    });
    const text = out.bytes.toString('utf8');
    for (const n of ['مريم الحمادي', 'أحمد السويدي', 'प्रिया शर्मा', 'राहुल वर्मा', 'user1@example.com']) expect(text).not.toContain(n);
    expect(text).toContain(fs.readFileSync(web('ara-langdata.txt'), 'utf8').split('\n')[0]!.slice(0, 20)); // comments kept
    await mobile(rec, page, '/data/anonymise-a-csv', 'anonymise csv', async () => {
      await hydrated(page);
      await page.getByLabel('Data: file').setInputFiles(made('survey-2026-03.csv'));
      await expect(page.getByRole('region', { name: 'Anonymised table' })).toBeVisible();
    });
    noErrors(rec);
  });

  test('NPS/CSAT/CES: real survey in chain 4; an empty CSV; Arabic and Hindi comments; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 4 scores survey-2026-03.csv for NPS, CSAT and CES.');
    await page.goto('/research/nps-csat-and-ces-calculator');
    await rec.step('edge (empty): 0-byte CSV', 'edge', async () => {
      await dropped(page, edge('empty.csv', Buffer.alloc(0)));
      rec.note(`NPS, empty CSV: "${await problem(page)}"`);
    });
    await rec.step('edge (non-English): Arabic and Hindi comments', 'edge', async () => {
      await dropped(page, intlCsv());
      await expect(page.locator('#nc')).toHaveValue('3', { timeout: 30_000 });
      await expect(tool(page)).toContainText('40 responses');
      rec.note(`NPS, Arabic/Hindi CSV: scored like any other (${(await tool(page).getByText(/^NPS -?\d+$/).first().textContent())?.trim()}, 40 responses)`);
    });
    await mobile(rec, page, '/research/nps-csat-and-ces-calculator', 'nps', async () => {
      await dropped(page, made('survey-2026-03.csv'));
      await expect(page.locator('#nc')).toHaveValue('3', { timeout: 30_000 });
    });
    noErrors(rec);
  });

  test('Feedback analyser: real survey in chain 4; Arabic and Hindi comments; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real file: chain 4 analyses survey-2026-03.csv and asks with sources.');
    await page.goto('/research/feedback-and-review-analyser');
    await rec.step('edge (non-English): Arabic and Hindi comments', 'edge', async () => {
      await dropped(page, intlCsv());
      await expect(page.locator('#tc')).toHaveValue('4', { timeout: 30_000 });
      rec.note(`Feedback analyser, Arabic/Hindi comments: "${await problem(page)}"`);
      await expect(stat(page, 'Unsure')).toContainText('40');
    });
    await mobile(rec, page, '/research/feedback-and-review-analyser', 'feedback analyser', async () => {
      await dropped(page, made('survey-2026-03.csv'));
      await expect(page.locator('#tc')).toHaveValue('6', { timeout: 30_000 });
    });
    noErrors(rec);
  });
});
