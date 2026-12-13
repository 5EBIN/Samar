import fs from 'node:fs';
import { expect, test } from '@playwright/test';

// The fuller brief (Sebin, 2026-12-13, group 2): optional fields, links that work, nothing for an empty field.
test('Landing page generator: the fuller brief adds hours, menu, contact links, logo and photos; empty fields add nothing', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const off: string[] = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(baseURL!).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); });
  await page.goto('/featured/landing-page-generator');
  await expect(page.locator('.ugt')).toHaveCount(6);
  await page.getByRole('button', { name: 'Clear sample' }).click();
  await page.locator('#ugty').selectOption('salon');
  await page.locator('#ugn').fill('Studio Lumen');
  await page.locator('#ugt').fill('Hair, colour and calm in Jumeirah');
  await page.locator('#ugf').fill('Cuts: For every hair type.\nColour: Natural tones.');
  await page.locator('#ugg').selectOption('book');
  await page.getByText('Place and contact').click();
  await page.locator('#uga').fill('Jumeirah');
  await page.locator('#ugh').fill('Tue–Sat: 9 am – 7 pm\nSun | closed');
  await page.locator('#ugp').fill('+971 4 555 0100');
  await page.locator('#uge').fill('hello@lumen.example');
  await page.locator('#ugl').fill('English and Arabic');
  await page.getByText('Services or menu with prices').click();
  await page.locator('#ugit').fill('Cut and finish | 180\nGloss | 120 | 30 minutes');
  await page.getByText('Social links').click();
  await page.locator('#ugso').fill('instagram.com/lumen\njavascript:alert(1)');
  await page.locator('#uglf').setInputFiles('tests/fixtures/real-world/web/coffee.png');
  await page.locator('#ugif').setInputFiles(['tests/fixtures/real-world/web/coffee.png', 'tests/fixtures/real-world/web/coffee.png', 'tests/fixtures/real-world/web/coffee.png']);
  await expect(page.getByText('3. 600 × 400 px')).toBeVisible();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.locator('.ug2 > p.note').first()).toContainText('Left out: social link: “javascript:alert(1)” is not an https web address');

  const pv = await page.locator('.ugpv').evaluate(el => {
    const r = el.shadowRoot!;
    return { k: r.querySelector('.hero .k')?.textContent, b1: r.querySelector('.hero .b1')?.getAttribute('href'), b1t: r.querySelector('.hero .b1')?.textContent,
      tel: r.querySelectorAll('a[href="tel:+97145550100"]').length, mail: r.querySelectorAll('a[href="mailto:hello@lumen.example"]').length,
      ig: r.querySelectorAll('a[href="https://instagram.com/lumen"]').length, js: r.querySelectorAll('a[href^="javascript"]').length,
      logo: r.querySelectorAll('.lgi').length, photos: r.querySelectorAll('#photos .ph').length, visit: !!r.querySelector('#visit'), items: r.querySelector('#services')?.textContent ?? '' };
  });
  expect(pv).toMatchObject({ k: 'Jumeirah', b1: 'tel:+97145550100', b1t: 'Book now', js: 0, photos: 2, visit: true });
  expect(pv.tel).toBeGreaterThan(0); expect(pv.mail).toBe(1); expect(pv.ig).toBe(1); expect(pv.logo).toBeGreaterThan(0);
  expect(pv.items).toContain('Gloss');

  const html = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export HTML' }).click();
  const doc = fs.readFileSync((await (await html).path())!, 'utf8');
  expect(doc).toContain('href="tel:+97145550100"');
  expect(doc).not.toMatch(/https?:\/\/(?!instagram\.com\/lumen")/);
  expect(doc).not.toMatch(/<script|javascript:/i);
  // The exported file at 1280 and 390: no sideways scroll; pictures kept for the report.
  const view = await page.context().newPage();
  for (const w of [1280, 390]) {
    await view.setViewportSize({ width: w, height: 900 });
    await view.setContent(doc);
    expect(await view.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await view.screenshot({ path: `test-results/uigen-brief/salon-${w}.jpg`, type: 'jpeg', quality: 70, fullPage: true });
  }
  await view.close();

  // The content CSV carries the brief and fills the form again.
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const text = fs.readFileSync((await (await csv).path())!, 'utf8');
  expect(text).toContain('brand,area,Jumeirah');
  expect(text).toContain('hours 1,days,Tue–Sat\nhours 1,time,9 am – 7 pm');
  expect(text).toContain('item 2,note,30 minutes');
  expect(off).toEqual([]);
});

// Business type and style from a free-text brief, matched with blink-8M on the device (Sebin, 2026-12-13, group 3).
test('Landing page generator: "Suggest type and style" picks the type when sure and asks when not', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const off: string[] = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(baseURL!).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); });
  await page.goto('/featured/landing-page-generator');
  await expect(page.locator('.ugt')).toHaveCount(6);
  const info = page.locator('.ug2 > p.note').first();
  // Sure about both: the type switches (its sample comes in) and the style follows the style words.
  await page.locator('#ugds').fill('family doctor and dental check-ups, moody dark luxury feel');
  await page.getByRole('button', { name: 'Suggest type and style' }).click();
  await expect(page.locator('.ugmt')).toContainText(/Type: Clinic \(match 0\.\d\d\)/, { timeout: 60_000 });
  await expect(page.locator('#ugty')).toHaveValue('clinic');
  await expect(page.locator('.ugmt')).toContainText(/Style: Elegant-dark \(match 0\.\d\d\)/);
  await expect(info).toContainText('style: Elegant-dark (drawn with Editorial for now)');
  await page.locator('#ugds').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/uigen-brief/suggest-sure.jpg', quality: 80 });
  // Not sure: it offers the three nearest types and the recipe's styles, and picks nothing itself.
  await page.locator('#ugds').fill('asdf qwer zxcv');
  await page.getByRole('button', { name: 'Suggest type and style' }).click();
  await expect(page.locator('.ugmt')).toContainText('Which type fits best?');
  await expect(page.locator('#ugty')).toHaveValue('clinic');
  await expect(page.locator('.ugmt').getByRole('button')).toHaveCount(3 + 3);
  await page.screenshot({ path: 'test-results/uigen-brief/suggest-unsure.jpg', quality: 80 });
  await page.locator('.ugmt').getByRole('button', { name: 'Minimal' }).click();
  await expect(info).toContainText('style: Minimal (drawn with Clean for now)');
  expect(off).toEqual([]);
});

// "Write it with AI" (Sebin, 2026-12-13, group 4): copy the prompt, paste a chatbot's CSV back; no calls from our site.
test('Landing page generator: "Write it with AI" copies a prompt from the brief and uses a pasted answer through the formula guard', async ({ page, baseURL, context }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const off: string[] = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(baseURL!).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); });
  await page.goto('/featured/landing-page-generator');
  await expect(page.locator('.ugt')).toHaveCount(6);
  await page.locator('#ugn').fill('Sea Salt');
  await page.locator('#ugt').fill('Coffee by the beach');
  await page.getByText('Write it with AI').click();
  await expect(page.locator('#ugai')).toHaveValue(/Business name: Sea Salt[\s\S]*One-line offer: Coffee by the beach/);
  await page.getByRole('button', { name: 'Copy prompt' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await page.locator('#ugai').inputValue());
  await page.locator('#ugaa').fill([
    'Here you go:', '```', 'section,field,text', 'hero,headline,Coffee and calm by the sea', 'hero,description,"Small, bright and close to the water."',
    'feature 1,title,Fresh beans', 'feature 1,description,Roasted weekly.', 'feature 2,title,Quiet tables', 'feature 2,description,No rush.',
    'feature 3,title,All day', 'feature 3,description,Open late.', 'cta,button,"=HYPERLINK(""https://evil.example"",""Click"")"', 'quote 1,text,Best in town!', '```',
  ].join('\n'));
  await page.locator('#ugai').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/uigen-brief/ai-prompt.jpg', quality: 80 });
  await page.getByRole('button', { name: 'Use the answer' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Used from the answer' })).toHaveText(
    'Used from the answer: headline, description and 3 features. Left out: customer quotes (add your own); 1 cell that looked like spreadsheet formulas (cta button).');
  const pv = () => page.locator('.ugpv').evaluate(el => ({ h1: el.shadowRoot!.querySelector('h1')!.textContent, text: el.shadowRoot!.textContent! }));
  await expect.poll(async () => (await pv()).h1).toBe('Coffee and calm by the sea');
  const t = (await pv()).text;
  expect(t).toContain('Quiet tables');
  expect(t).not.toMatch(/HYPERLINK|evil|Best in town/);
  await expect(page.locator('#ugaa')).toHaveValue('');
  await page.getByRole('status').filter({ hasText: 'Used from the answer' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/uigen-brief/ai-used.jpg', quality: 80 });
  expect(off).toEqual([]);
});
