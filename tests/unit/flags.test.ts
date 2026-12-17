// While the Website maker flag is off, nothing on the public site lists it (Sebin, 2026-12-15).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { flags, SITEMAKER_MARKS, SLIDES_MARKS } from '@/lib/flags';
import { allTools, guides, posts, tools } from '@/lib/registry';

const marked = (s: string) => SITEMAKER_MARKS.some(r => r.test(s));
const llms = fs.readFileSync('app/llms.txt/route.ts', 'utf8');
const sitemap = fs.readFileSync('app/sitemap.ts', 'utf8');

describe.runIf(!flags.sitemaker)('Website maker flag off', () => {
  it('is off in manifest/flags.json', () => { expect(flags.sitemaker).toBe(false); });
  it('no tool in the catalogue or Featured is the Website maker', () => {
    for (const t of tools) expect(marked(JSON.stringify(t)), t.id).toBe(false);
    for (const t of allTools.filter(t => marked(JSON.stringify(t)))) expect(t.status, t.id).toBe('off');
  });
  it('no guide or post about it is published', () => {
    for (const g of [...guides, ...posts]) expect(marked(JSON.stringify(g)), g.slug).toBe(false);
  });
  it('the sitemap and llms.txt builders name it nowhere', () => {
    expect(marked(llms)).toBe(false); expect(marked(sitemap)).toBe(false);
  });
});

// The Slide maker (2026-12-17) is built before the Website maker and stays off the public site until finished.
const slideMarked = (s: string) => SLIDES_MARKS.some(r => r.test(s));
describe.runIf(!flags.slides)('Slide maker flag off', () => {
  it('is off in manifest/flags.json', () => { expect(flags.slides).toBe(false); });
  it('no tool, guide or post in the catalogue is the Slide maker', () => {
    for (const t of tools) expect(slideMarked(JSON.stringify(t)), t.id).toBe(false);
    for (const t of allTools.filter(t => slideMarked(JSON.stringify(t)))) expect(t.status, t.id).toBe('off');
    for (const g of [...guides, ...posts]) expect(slideMarked(JSON.stringify(g)), g.slug).toBe(false);
  });
  it('the sitemap and llms.txt builders name it nowhere', () => { expect(slideMarked(llms)).toBe(false); expect(slideMarked(sitemap)).toBe(false); });
});
