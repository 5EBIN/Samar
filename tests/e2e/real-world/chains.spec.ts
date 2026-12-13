// Real-world chains (Sebin, 2026-12-13): one test each; the file each step saves is the file the next step opens.
import fs from 'node:fs';
import sharp from 'sharp';
import { dropped, expect, hasPhotoMetadata, made, pdfAllText, pdfInfo, pdfText, stat, test, tool, web } from './helpers';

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
    const lossless = await rec.step('Compress PDF: lossless', 'chain', async () => {
      await page.goto('/pdf/compress-pdf');
      await dropped(page, imgs.path);
      await expect(page.getByText('images.pdf')).toBeVisible();
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(stat(page, 'Saved')).not.toContainText('–', { timeout: 120_000 });
      return rec.download(() => page.getByRole('button', { name: 'Save compressed PDF' }).click());
    });
    // Strong with its default settings first: on photos the images-to-PDF step already re-encoded, it may not shrink;
    // the tool must then say so (it still offers the file, as the demo did: listed under findings in the report).
    const strongDefault = await rec.step('Compress PDF: strong, default settings', 'chain', async () => {
      await page.getByRole('button', { name: 'Strong' }).click();
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 120_000 });
      await expect(tool(page).locator('.msg')).toBeVisible();
      return { msg: await tool(page).locator('.msg').textContent(), saved: await stat(page, 'Saved').locator('b').textContent() };
    });
    rec.note(`Compress PDF strong (default settings) on the 3-photo PDF: "${strongDefault.msg}", saved ${strongDefault.saved}`);
    if (strongDefault.saved === '0%') expect(strongDefault.msg).toBe('This file is already compact.');
    else expect(strongDefault.msg).toMatch(/^\d+% smaller\.$/);
    const strong = await rec.step('Compress PDF: strong, screen resolution', 'chain', async () => {
      await page.locator('#cdpi').selectOption('1');
      await page.getByRole('button', { name: 'Compress', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Compress', exact: true })).toBeEnabled({ timeout: 120_000 });
      await expect(tool(page).locator('.msg.ok')).toHaveText(/^\d+% smaller\.$/);
      return rec.download(() => page.getByRole('button', { name: 'Save compressed PDF' }).click());
    });
    rec.note(`Compress PDF on 3 photos: ${imgs.bytes.length} B → lossless ${lossless.bytes.length} B, strong at screen resolution ${strong.bytes.length} B`);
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
      await page.getByRole('button', { name: 'Copy prompt' }).click();
    });
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toContain('What is the hotel nightly cap in Dubai?');
    expect(prompt).toContain('[1]');
    expect(prompt).toContain(md.name);
    expect(prompt).toContain('900 dirhams');
    expect(prompt).not.toContain('4.2 million');
    await rec.shots('chain1 search and prompt');
  });
});
