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

/** The first n airports from the CC0 airport-codes CSV as JSON objects (real data for the JSON tools). */
function airportsJson(n: number) {
  const lines = fs.readFileSync(web('airport-codes-20k.csv'), 'utf8').split('\n').filter(Boolean);
  const split = (l: string) => { const out: string[] = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  const h = split(lines[0]!);
  return lines.slice(1, n + 1).map(l => { const v = split(l); return Object.fromEntries(h.map((k, i) => [k, k === 'elevation_ft' && v[i] ? Number(v[i]) : v[i] || null])); });
}

test.describe('text and dev', () => {
  test('JSON formatter: 500 real airports; JSON cut short; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const js = JSON.stringify(airportsJson(500));
    await page.goto('/dev/json-formatter');
    const ta = page.getByLabel('JSON', { exact: true });
    await rec.step('real: 500 airports, minified then formatted with sorted keys', 'real', async () => {
      await setText(ta, js);
      await page.getByRole('button', { name: 'Format' }).click();
      await expect(tool(page).locator('.msg.ok')).toHaveText('Valid JSON');
      await page.getByLabel('Sort keys').check();
      await expect(ta).toHaveValue(/^\[\n {2}\{\n {4}"continent"/);
      const saved = await rec.download(() => page.getByRole('button', { name: 'Save .json' }).click());
      expect(JSON.parse(saved.bytes.toString('utf8'))).toHaveLength(500);
    });
    await rec.step('edge (corrupt): cut short mid-string', 'edge', async () => {
      await setText(ta, js.slice(0, 1000));
      await page.getByRole('button', { name: 'Format' }).click();
      const m = await problem(page);
      expect(m).toMatch(/\(line 1, column \d+\)/);
      rec.note(`JSON formatter, cut-short JSON: "${m}"`);
    });
    await mobile(rec, page, '/dev/json-formatter', 'json formatter', async () => {
      await setText(page.getByLabel('JSON', { exact: true }), JSON.stringify(airportsJson(20)));
      await page.getByRole('button', { name: 'Format' }).click();
      await expect(tool(page).locator('.msg.ok')).toHaveText('Valid JSON');
    });
    noErrors(rec);
  });

  test('Diff checker: two versions of the real CO2 CSV; two 2 MB airport files; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const a = fs.readFileSync(web('co2-mm-mlo.csv'), 'utf8').split('\n');
    const b = [...a]; b.splice(10, 1); b[20] = b[20]! + ',revised'; b.push('2026-01,2026.04,427.1,427.1,427.0,-1');
    await page.goto('/dev/diff-checker');
    await rec.step('real: co2-mm-mlo.csv, one row removed, one changed, one added', 'real', async () => {
      await setText(page.getByLabel('Original'), a.join('\n'));
      await setText(page.getByLabel('Changed'), b.join('\n'));
      await expect(page.getByText('+2 added')).toBeVisible();
      await expect(page.getByText('−2 removed')).toBeVisible();
      await page.getByLabel('Changes only').check();
      await expect(page.getByRole('region', { name: 'Differences' })).toContainText('2026-01,2026.04,427.1');
    });
    await rec.step('edge (huge): airport-codes-20k.csv (2 MB) against itself with 3 rows changed', 'edge', async () => {
      const x = fs.readFileSync(web('airport-codes-20k.csv'), 'utf8'), lines = x.split('\n');
      for (const i of [100, 5000, 15000]) lines[i] = lines[i]!.replace(/,/, ',CHANGED-');
      await setText(page.getByLabel('Original'), x);
      await setText(page.getByLabel('Changed'), lines.join('\n'));
      await expect(page.getByText('+3 added')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('−3 removed')).toBeVisible();
    });
    await mobile(rec, page, '/dev/diff-checker', 'diff checker', async () => {
      await setText(page.getByLabel('Original'), a.slice(0, 40).join('\n'));
      await setText(page.getByLabel('Changed'), b.slice(0, 40).join('\n'));
      await expect(page.getByRole('region', { name: 'Differences' })).toContainText('revised');
    });
    noErrors(rec);
  });

  test('Regex tester: IATA codes in the real 2 MB airports CSV; Arabic words with \\p{Script}; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const csv = fs.readFileSync(web('airport-codes-20k.csv'), 'utf8');
    await page.goto('/dev/regex-tester');
    await rec.step('real: rows for UAE regions (,AE,AE-…,) in 2 MB of CSV', 'real', async () => {
      await setText(page.getByLabel('Test text'), csv);
      await page.getByLabel('Pattern').fill(',AE,AE-[A-Z]+,');
      const want = csv.match(/,AE,AE-[A-Z]+,/g)!.length;
      await expect(page.getByLabel('Match count')).toHaveText(new RegExp(`^${want}\\+?$`), { timeout: 30_000 });
      rec.note(`Regex tester, UAE rows in 2 MB CSV: ${await page.getByLabel('Match count').textContent()} (Node finds ${want})`);
    });
    await rec.step('edge (non-English): Arabic words with \\p{Script=Arabic}+ and the u flag', 'edge', async () => {
      await setText(page.getByLabel('Test text'), 'Dubai دبي and Abu Dhabi أبوظبي');
      await page.getByLabel('Pattern').fill('\\p{Script=Arabic}+');
      const u = page.getByRole('button', { name: /^u · / });
      if ((await u.getAttribute('aria-pressed')) !== 'true') await u.click();
      await expect(page.getByRole('region', { name: 'Highlighted matches' }).locator('mark')).toHaveText(['دبي', 'أبوظبي']);
    });
    await mobile(rec, page, '/dev/regex-tester', 'regex tester', async () => {
      await setText(page.getByLabel('Test text'), csv.slice(0, 5000));
      await page.getByLabel('Pattern').fill('[A-Z]{4}');
      await expect(page.getByLabel('Match count')).not.toHaveText('0');
    });
    noErrors(rec);
  });

  test('Decoder: Base64 of a real CSV; bad Base64 and URL-encoded Hindi; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const csv = fs.readFileSync(web('type-counts.csv'), 'utf8');
    await page.goto('/dev/jwt-base64-and-url-decoder');
    await rec.step('real: type-counts.csv as Base64, decoded', 'real', async () => {
      await page.getByRole('button', { name: 'Base64' }).click();
      await page.getByRole('button', { name: 'Decode' }).click();
      await setText(page.getByLabel('Text'), Buffer.from(csv).toString('base64'));
      await expect(page.getByRole('region', { name: 'Result' })).toHaveText(csv.trimEnd() === csv ? csv : new RegExp('^' + csv.trimEnd().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    });
    await rec.step('edge (corrupt): not Base64; (non-English) URL-encoded Hindi', 'edge', async () => {
      await setText(page.getByLabel('Text'), 'not*base64!');
      rec.note(`Decoder, bad Base64: "${await problem(page)}"`);
      await page.getByRole('button', { name: 'URL' }).click();
      await page.getByRole('button', { name: 'Decode' }).click();
      await setText(page.getByLabel('Text'), encodeURIComponent('यात्रा और विशेष'));
      await expect(page.getByRole('region', { name: 'Result' })).toHaveText('यात्रा और विशेष');
    });
    await mobile(rec, page, '/dev/jwt-base64-and-url-decoder', 'decoder', async () => {
      await expect(page.getByRole('region', { name: 'Payload' })).toBeVisible();
    });
    noErrors(rec);
  });

  test('JSON to TypeScript: 200 real airports; JSON cut short; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/dev/json-to-typescript');
    const out = page.getByRole('region', { name: 'Generated code' });
    await rec.step('real: 200 airports to TypeScript', 'real', async () => {
      await setText(page.getByLabel('JSON', { exact: true }), JSON.stringify(airportsJson(200)));
      await expect(out).toContainText('iata_code', { timeout: 30_000 });
      await expect(out).toContainText(/elevation_ft\??: (null \| )?number/);
      rec.note(`JSON to TypeScript, 200 airports: "${await tool(page).locator('.msg').first().textContent()}"`);
    });
    await rec.step('edge (corrupt): cut short', 'edge', async () => {
      await setText(page.getByLabel('JSON', { exact: true }), JSON.stringify(airportsJson(3)).slice(0, 150));
      rec.note(`JSON to TypeScript, cut-short JSON: "${await problem(page)}"`);
    });
    await mobile(rec, page, '/dev/json-to-typescript', 'json to typescript', async () => {
      await setText(page.getByLabel('JSON', { exact: true }), JSON.stringify(airportsJson(10)));
      await expect(out).toContainText('iata_code');
    });
    noErrors(rec);
  });

  test('Timestamps: a real date from the survey; a value out of range; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/dev/timestamp-and-time-zones');
    const h2 = tool(page).getByRole('heading', { level: 2 });
    await rec.step('real: 2026-03-02 09:30 Dubai (first survey response) as Unix', 'real', async () => {
      await page.getByLabel('Unix timestamp').fill(String(Date.parse('2026-03-02T09:30:00+04:00') / 1000));
      await expect(h2).toContainText('2026-03-02T05:30:00Z');
      await expect(page.getByRole('row', { name: /Dubai/ })).toContainText('09:30:00');
    });
    await rec.step('edge: 99999999999999999 and -1', 'edge', async () => {
      await page.getByLabel('Unix timestamp').fill('99999999999999999');
      rec.note(`Timestamps, 99999999999999999: "${await h2.textContent()}"`);
      await expect(h2).toHaveText('Not a valid date');
      await page.getByLabel('Unix timestamp').fill('-1');
      await expect(h2).toContainText('1969-12-31T23:59:59Z');
    });
    await mobile(rec, page, '/dev/timestamp-and-time-zones', 'timestamps', async () => {
      await page.getByLabel('Unix timestamp').fill('1772429400');
      await expect(page.getByRole('row', { name: /Dubai/ })).toBeVisible();
    });
    noErrors(rec);
  });

  test('Markdown to HTML: the real DECISIONS.md; Arabic Markdown; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const md = fs.readFileSync('docs/DECISIONS.md', 'utf8');
    const firstH2 = md.match(/^## (.+)$/m)![1]!.replace(/[`*_]/g, '').trim();
    await page.goto('/dev/markdown-to-html');
    const pv = page.getByRole('region', { name: 'Preview' });
    await rec.step(`real: docs/DECISIONS.md (${Math.round(md.length / 1024)} KB)`, 'real', async () => {
      await setText(page.getByLabel('Markdown'), md);
      await expect(pv.getByRole('heading', { level: 2 }).first()).toContainText(firstH2.slice(0, 30), { timeout: 30_000 });
      const h = await rec.download(() => page.getByRole('button', { name: 'Save .html' }).click());
      expect(h.bytes.toString('utf8')).not.toMatch(/<script/i);
    });
    await rec.step('edge (non-English): Arabic Markdown with a list and a table', 'edge', async () => {
      await setText(page.getByLabel('Markdown'), '# ملاحظات الإصدار\n\n- ضغط ملفات PDF\n- دمج الملفات\n\n| الأداة | الحالة |\n|---|---|\n| OCR | جاهز |\n');
      await expect(pv.getByRole('heading', { name: 'ملاحظات الإصدار' })).toBeVisible();
      await expect(pv.getByRole('cell', { name: 'جاهز' })).toBeVisible();
    });
    await mobile(rec, page, '/dev/markdown-to-html', 'markdown', async () => {
      await setText(page.getByLabel('Markdown'), md.slice(0, 6000));
      await expect(pv.getByRole('heading').first()).toBeVisible();
    });
    noErrors(rec);
  });

  test('Word counter: real Hindi text (OCR text in chain 2); 19 MB of text near the 20 MB limit; 390 px', async ({ page, rec }) => {
    test.setTimeout(400_000);
    const hi = fs.readFileSync(web('hin-langdata.txt'), 'utf8').split('\n').slice(0, 50).join('\n');
    const words = hi.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
    await page.goto('/text/word-and-character-counter');
    const counts = page.getByRole('group', { name: 'Counts' });
    await rec.step('edge (non-English): 50 lines of Hindi', 'edge', async () => {
      await setText(page.getByLabel('Text'), hi);
      rec.note(`Word counter, 50 Hindi lines: ${await counts.locator('.stat', { hasText: 'Words' }).locator('b').textContent()} words (whitespace split with a letter or digit: ${words})`);
      // The browser's own word breaker is the reference (Chromium's splits one Hindi word more than Node's).
      const seg = await page.evaluate(t => [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(t)].filter(x => x.isWordLike).length, hi);
      expect(Math.abs(seg - words)).toBeLessThanOrEqual(3);
      await expect(counts.locator('.stat', { hasText: 'Words' })).toContainText(seg.toLocaleString('en'));
    });
    await rec.step('edge (huge): words-19mb.txt', 'edge', async () => {
      const big = fs.readFileSync(large('words-19mb.txt'), 'utf8');
      await setText(page.getByLabel('Text'), big);
      await expect(counts.locator('.stat', { hasText: 'Words' })).not.toContainText(/^Words0$/, { timeout: 120_000 });
      rec.note(`Word counter, 19 MB text: ${await counts.locator('.stat', { hasText: 'Words' }).locator('b').textContent()} words`);
    });
    await mobile(rec, page, '/text/word-and-character-counter', 'word counter', async () => {
      await setText(page.getByLabel('Text'), hi);
    });
    noErrors(rec);
  });
});

test.describe('AI tools', () => {
  test('Prompt library: real use in chain 5; an Arabic search with no match; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real use: chain 5 fills "Resume bullet rewrite" with a real flagged bullet and copies it.');
    await page.goto('/ai/prompt-library');
    await rec.step('edge (non-English): search "ملخص" (summary)', 'edge', async () => {
      await page.getByLabel('Search templates').fill('ملخص');
      await expect(page.locator('.pc')).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('No template selected');
      await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeDisabled();
      rec.note(`Prompt library, Arabic search: "${(await tool(page).innerText()).match(/No template[^\n]*\n?[^\n]*/)?.[0]?.replace(/\n/g, ' | ')}"`);
    });
    await mobile(rec, page, '/ai/prompt-library', 'prompt library', async () => {
      await page.getByLabel('Search templates').fill('sql');
      await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('SQL from plain English');
    });
    noErrors(rec);
  });

  test('Token counter: the real DECISIONS.md; Hindi; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const md = fs.readFileSync('docs/DECISIONS.md', 'utf8');
    await page.goto('/ai/token-counter');
    const tok = page.locator('.stat', { hasText: 'Tokens (generic estimate)' });
    await rec.step('real: docs/DECISIONS.md', 'real', async () => {
      await setText(page.getByLabel('Text to count'), md);
      await expect(page.locator('.stat', { hasText: 'Characters' })).toContainText(md.length.toLocaleString('en'));
      rec.note(`Token counter, DECISIONS.md (${md.length.toLocaleString('en')} chars): ${await tok.locator('b').textContent()}`);
    });
    await rec.step('edge (non-English): 50 lines of Hindi', 'edge', async () => {
      const hi = fs.readFileSync(web('hin-langdata.txt'), 'utf8').split('\n').slice(0, 50).join('\n');
      await setText(page.getByLabel('Text to count'), hi);
      rec.note(`Token counter, Hindi (${[...hi].length} chars): ${await tok.locator('b').textContent()}`);
      await expect(tok).not.toContainText(/NaN|Infinity/);
    });
    await mobile(rec, page, '/ai/token-counter', 'token counter', async () => {
      await setText(page.getByLabel('Text to count'), md.slice(0, 3000));
      await expect(tok).not.toContainText(/^Tokens \(generic estimate\)0$/);
    });
    noErrors(rec);
  });

  test('PII redactor: real OCR text in chain 2; Arabic text with UAE numbers and emails; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    rec.note('Real text: chain 2 redacts the OCR text of the scanned invoices.');
    await page.goto('/ai/pii-and-secret-redactor');
    const out = page.getByLabel('Redacted text');
    await rec.step('edge (non-English): Arabic with a +971 number, an email and an IBAN', 'edge', async () => {
      const ar = 'مرحبا، اسمي مريم. بريدي mariam.h@example.ae ورقمي +971 50 123 4567. الحساب AE070331234567890123456 شكرا.';
      await page.getByLabel('Your text').fill(ar);
      await expect(out).not.toContainText('mariam.h@example.ae');
      await expect(out).not.toContainText('123 4567');
      await expect(out).toContainText('مرحبا، اسمي مريم.');
      rec.note(`PII redactor, Arabic: "${(await out.textContent())!.trim()}"`);
    });
    await mobile(rec, page, '/ai/pii-and-secret-redactor', 'pii redactor', async () => {
      await expect(out).toContainText('[EMAIL_1]');
    });
    noErrors(rec);
  });

  test('LLM cost calculator: a real month of survey summaries; a negative and an empty price; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/ai/llm-cost-calculator');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const h2 = tool(page).getByRole('heading', { level: 2 });
    await rec.step('real: 2,000 tokens in, 300 out, 500 calls a day, 30 days', 'real', async () => {
      for (const [k, v] of [['input', 2000], ['output', 300], ['calls', 500], ['days', 30]] as const) await page.locator(`#c_${k}`).fill(String(v));
      await expect(h2).toHaveText('Option C costs about $14.40 a month; Option B about $157.50');
    });
    await rec.step('edge: a negative price, then an empty one', 'edge', async () => {
      await page.getByLabel('Input price of option 3').fill('-5');
      rec.note(`Cost calculator, input price -5: "${await h2.textContent()}"`);
      await page.getByLabel('Input price of option 3').fill('');
      rec.note(`Cost calculator, empty input price: "${await h2.textContent()}"`);
      await expect(tool(page)).not.toContainText(/NaN|-\$/);
    });
    await mobile(rec, page, '/ai/llm-cost-calculator', 'cost calculator', async () => {
      await expect(h2).toBeVisible();
    });
    noErrors(rec);
  });

  test('Prompt linter: a real working prompt; empty, Arabic, and over 100,000 characters; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    await page.goto('/ai/prompt-linter');
    const score = tool(page).locator('.big');
    await rec.step('real: a support-reply prompt', 'real', async () => {
      await setText(page.getByLabel('Prompt'), 'You are a customer support agent for a grocery delivery app in Dubai. Context: the customer below says their order came late twice this week. Reply in under 120 words, in a warm, plain tone, as 3 short paragraphs. Offer one concrete fix. Example: "I\'m sorry your order was late again."\n\nCustomer message: """The app keeps logging me out and my order came 40 minutes late."""');
      rec.note(`Prompt linter, support prompt: ${await score.textContent()}`);
      expect(Number(await score.textContent())).toBeGreaterThanOrEqual(80);
    });
    await rec.step('edge: empty, Arabic, 100,001 characters', 'edge', async () => {
      await setText(page.getByLabel('Prompt'), '');
      await expect(page.getByText('Type or paste a prompt to see its score.')).toBeVisible(); // app bug 10
      await expect(score).toHaveCount(0);
      await setText(page.getByLabel('Prompt'), 'أنت محرر. أعد كتابة النص التالي في خمس نقاط، أقل من ٨٠ كلمة.');
      rec.note(`Prompt linter, Arabic prompt: ${await score.textContent()}, "${await problem(page)}"`);
      await setText(page.getByLabel('Prompt'), 'Summarise this. '.repeat(6251).slice(0, 100_001));
      rec.note(`Prompt linter, 100,001 chars: "${await problem(page, 10_000)}"`);
    });
    await mobile(rec, page, '/ai/prompt-linter', 'prompt linter', async () => {
      await expect(score).toHaveText('33');
    });
    noErrors(rec);
  });

  test('JSON schema to prompt: the JSON Schema that JSON to TypeScript makes from real airports; a schema with no properties; 390 px', async ({ page, rec }) => {
    test.setTimeout(300_000);
    const schema = await rec.step('real: airports → JSON to TypeScript → JSON Schema', 'real', async () => {
      await page.goto('/dev/json-to-typescript');
      await setText(page.getByLabel('JSON', { exact: true }), JSON.stringify(airportsJson(50)));
      await page.getByRole('button', { name: 'JSON Schema' }).click();
      const out = page.getByRole('region', { name: 'Generated code' });
      await expect(out).toContainText('"$schema"');
      return (await out.textContent())!;
    });
    await rec.step('real: that schema to a prompt', 'real', async () => {
      await page.goto('/ai/json-schema-to-prompt');
      await setText(page.getByLabel('JSON Schema'), schema);
      await expect(page.getByText(/^Valid schema: \d+ fields$/)).toBeVisible();
      await expect(page.getByLabel('Prompt')).toContainText('iata_code');
      rec.note(`JSON schema to prompt, airports: "${await page.getByText(/^Valid schema: \d+ fields$/).textContent()}"`);
    });
    await rec.step('edge: valid JSON that is not a schema with fields', 'edge', async () => {
      await setText(page.getByLabel('JSON Schema'), '{"type":"object"}');
      const m = tool(page).locator('.msg').first();
      await expect(m).toBeVisible();
      rec.note(`JSON schema to prompt, no properties: "${(await m.textContent())!.trim()}"`);
    });
    await mobile(rec, page, '/ai/json-schema-to-prompt', 'json schema to prompt', async () => {
      await expect(page.getByText(/^Valid schema: \d+ fields$/)).toBeVisible();
    });
    noErrors(rec);
  });
});
