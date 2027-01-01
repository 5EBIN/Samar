// Search and share metadata (Sebin, 2026-12-21): JSON-LD shapes, Open Graph tags and the icon files.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers';
import { ICONS, OG_IMAGE, social } from '@/lib/seo';
import { builders, inject, plan } from '../../lib/jsonld.mjs';
import { guides, posts, tools } from '@/lib/registry';

const png = (f: string) => { const b = fs.readFileSync(path.join(ROOT, 'public', f)); return { sig: b.subarray(1, 4).toString(), w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

describe('JSON-LD (written into the HTML at build time)', () => {
  const S = 'https://samar.orchideai.com';
  const b = builders(S);
  it('home: WebSite and Organization with name, absolute url and logo', () => {
    expect(b.website()).toEqual({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Samar', url: `${S}/` });
    expect(b.organization()).toEqual({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Samar', url: `${S}/`, logo: `${S}/icon-512.png` });
  });
  it('every tool: WebApplication with name, description, absolute url, category, browser OS and a free offer', () => {
    expect(tools.length).toBeGreaterThan(40);
    for (const t of tools) {
      const a = b.webApp(t);
      expect(a['@type']).toBe('WebApplication');
      expect(a.name).toBe(t.name);
      expect(a.description.length).toBeGreaterThan(10);
      expect(a.url).toBe(S + t.route);
      expect(['UtilitiesApplication', 'DesignApplication', 'DeveloperApplication']).toContain(a.applicationCategory);
      expect(a.operatingSystem).toBe('Any (web browser)');
      expect(a.offers).toEqual({ '@type': 'Offer', price: '0', priceCurrency: 'USD' });
    }
  });
  it('breadcrumbs: ListItems numbered from 1, each with a name and an absolute item', () => {
    const c = b.breadcrumbs([{ name: 'Tools', path: '/' }, { name: 'Guides', path: '/guides' }, { name: 'Merge PDF', path: '/guides/merge-pdf-files' }]);
    expect(c['@type']).toBe('BreadcrumbList');
    expect(c.itemListElement.map((i: { position: number }) => i.position)).toEqual([1, 2, 3]);
    expect(c.itemListElement[2].item).toBe(`${S}/guides/merge-pdf-files`);
  });
  it('guides are Article and posts BlogPosting, with dates, author, publisher logo and image', () => {
    const date = /^\d{4}-\d{2}-\d{2}$/;
    for (const [kind, list, type, base] of [['guide', guides, 'Article', '/guides/'], ['post', posts, 'BlogPosting', '/blog/']] as const) {
      expect(list.length).toBeGreaterThan(0);
      for (const d of list) {
        const a = b.article(kind, d, base + d.slug);
        expect(a['@type']).toBe(type);
        expect(a.headline).toBe(d.title);
        expect(a.url).toBe(S + base + d.slug);
        expect(a.mainEntityOfPage).toBe(a.url);
        expect(a.datePublished).toMatch(date);
        expect(a.datePublished <= a.dateModified).toBe(true);
        expect(a.author).toEqual({ '@type': 'Person', name: 'Sebin Shaiju' });
        expect(a.publisher.logo).toEqual({ '@type': 'ImageObject', url: `${S}/icon-512.png` });
        expect(a.image).toBe(`${S}/og.png`);
      }
    }
  });
  it('plan covers home, every tool, guide and post, and only uses WebSite, Organization, WebApplication, Article, BlogPosting and BreadcrumbList', () => {
    const p = plan(S, { tools, guides, posts });
    expect(p.size).toBe(1 + tools.length + guides.length + posts.length);
    const types = new Set([...p.values()].flat().map(x => x['@type']));
    expect([...types].sort()).toEqual(['Article', 'BlogPosting', 'BreadcrumbList', 'Organization', 'WebApplication', 'WebSite']);
  });
  it('serialised data stays inert: a "</script><img onerror>" string cannot close the block, and the JSON parses back the same', () => {
    const evil = { name: '</script><img src=x onerror=alert(1)>&\u2028\u2029' };
    const html = inject('<html><head><title>t</title></head><body></body></html>', evil);
    const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)!;
    expect(block[1]).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(block[1])).toEqual(evil);
    expect(html.indexOf(block[0])).toBeLessThan(html.indexOf('</head>'));
    expect(() => inject(html, evil)).toThrow(/already/);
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
  it('links a square PNG or ICO icon larger than 48 px, and no SVG (Google favicon guide; SEO check 2027-01-01)', () => {
    expect(ICONS.some(i => i.url.endsWith('.svg'))).toBe(false);
    expect(ICONS[0]).toEqual({ url: '/favicon.ico', sizes: '16x16 32x32 48x48' });
    const big = ICONS.filter(i => i.type === 'image/png').map(i => ({ ...png(i.url.slice(1)), sizes: i.sizes }));
    expect(big.length).toBeGreaterThan(0);
    for (const b of big) { expect(b.sig).toBe('PNG'); expect(b.w).toBe(b.h); expect(b.w).toBeGreaterThan(48); expect(b.sizes).toBe(`${b.w}x${b.h}`); }
  });
});
