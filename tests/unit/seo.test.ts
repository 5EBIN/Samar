// Search and share metadata (Sebin, 2026-12-21): JSON-LD shapes, Open Graph tags and the icon files.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers';
import { breadcrumbLd, OG_IMAGE, organizationLd, social, webAppLd, websiteLd } from '@/lib/seo';
import { tools } from '@/lib/registry';

const png = (f: string) => { const b = fs.readFileSync(path.join(ROOT, 'public', f)); return { sig: b.subarray(1, 4).toString(), w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

describe('JSON-LD', () => {
  it('home: WebSite and Organization with name, absolute url and logo', () => {
    const w = websiteLd(), o = organizationLd();
    expect(w).toMatchObject({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Samar' });
    expect(o).toMatchObject({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Samar' });
    for (const u of [w.url, o.url, o.logo]) expect(u).toMatch(/^https?:\/\/[^/]+\//);
    expect(o.logo.endsWith('/icon-512.png')).toBe(true);
  });
  it('every tool: WebApplication with name, description, absolute url, category, browser OS and a free offer', () => {
    expect(tools.length).toBeGreaterThan(40);
    for (const t of tools) {
      const a = webAppLd(t);
      expect(a['@type']).toBe('WebApplication');
      expect(a.name).toBe(t.name);
      expect(a.description.length).toBeGreaterThan(10);
      expect(a.url.endsWith(t.route)).toBe(true);
      expect(['UtilitiesApplication', 'DesignApplication', 'DeveloperApplication']).toContain(a.applicationCategory);
      expect(a.operatingSystem).toBe('Any (web browser)');
      expect(a.offers).toEqual({ '@type': 'Offer', price: '0', priceCurrency: 'USD' });
    }
  });
  it('breadcrumbs: ListItems numbered from 1, each with a name and an absolute item', () => {
    const b = breadcrumbLd([{ name: 'Tools', path: '/' }, { name: 'Guides', path: '/guides' }, { name: 'Merge PDF', path: '/guides/merge-pdf-files' }]);
    expect(b['@type']).toBe('BreadcrumbList');
    expect(b.itemListElement.map(i => i.position)).toEqual([1, 2, 3]);
    for (const i of b.itemListElement) { expect(i['@type']).toBe('ListItem'); expect(i.name).toBeTruthy(); expect(i.item).toMatch(/^https?:\/\//); }
  });
  it('has no FAQPage or HowTo markup anywhere in the app', () => {
    const src = ['lib/seo.ts', 'components/JsonLd.tsx'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    expect(src).not.toMatch(/['"](?:FAQPage|HowTo)['"]/);
  });
});

describe('Open Graph and icons', () => {
  it('every page gets og title, description, url, site name and the 1200x630 image, plus a large Twitter card', () => {
    const s = social('/pdf/compress-pdf', 'Compress PDF', 'Shrink a PDF');
    expect(s.openGraph).toMatchObject({ siteName: 'Samar', url: '/pdf/compress-pdf', title: 'Compress PDF', description: 'Shrink a PDF', type: 'website' });
    expect(s.twitter).toMatchObject({ card: 'summary_large_image', title: 'Compress PDF' });
    expect(png(OG_IMAGE.url.slice(1))).toEqual({ sig: 'PNG', w: 1200, h: 630 });
  });
  it('ships square icons at 48, 96, 192, 512 and 180 px, and a favicon.ico', () => {
    for (const n of [48, 96, 192, 512]) expect(png(`icon-${n}.png`)).toEqual({ sig: 'PNG', w: n, h: n });
    expect(png('apple-touch-icon.png')).toEqual({ sig: 'PNG', w: 180, h: 180 });
    const ico = fs.readFileSync(path.join(ROOT, 'public/favicon.ico'));
    expect([...ico.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
    expect(ico.readUInt16LE(4)).toBe(3);
  });
});
