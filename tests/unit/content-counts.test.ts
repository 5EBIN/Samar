// Decision 7 (2026-12-11): every count comes from the registry. 53 tools in the manifest, 50 shown (speech to text
// is switched off until the browser gate passes and Sebin enables it; the background remover went live in group 11,
// 2026-12-15, with its own guide; the Website maker, added in group 11 part 6, is off behind its flag until it meets
// its gates; the Slide maker, added 2026-12-17, is off behind its flag until finished), 51 guides: the 26 from M1/M2, one per live tool that had none (M3), and the bgremove guide.
// 2026-12-18 (Sebin: "there is no blog and guide for these 2"): a guide and a post each for the Website maker and the
// Slide maker, so 53 guides, 5 posts and 4 more routes.
// 2026-12-18 (Sebin: "Do both"): a post on PDF work on a deadline, so 6 posts.
// 2026-12-21: the deadline post got its route, so 114 routes.
// The demo (kit/demo) has the 51 tools that existed before the Website maker; its counts are checked against those.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { ROOT, read, readJson } from '../helpers';

const manifest = readJson<{ tools: { id: string; route: string; guides: string[]; status: string }[] }>('manifest/tools.json');
const shown = manifest.tools.filter(t => t.status !== 'off');
/** Tools added after the demo: not in its counts. */
const AFTER_DEMO = ['sitemaker', 'slides'];
const inDemo = manifest.tools.filter(t => !AFTER_DEMO.includes(t.id));
const routes = readJson<Record<string, string>>('manifest/routes.json');
const content = readJson<{ guides: unknown[]; posts: unknown[]; legal: unknown[]; prompts: number }>('.generated/content.json');

describe('registry counts', () => {
  it('has 53 tools (51 from the demo, the Website maker and the Slide maker), 53 guides, 6 posts, 2 legal pages and 15 prompts', () => {
    expect(manifest.tools).toHaveLength(53);
    expect(inDemo).toHaveLength(51);
    expect(content.guides).toHaveLength(53);
    expect(content.posts).toHaveLength(6);
    expect(content.legal).toHaveLength(2);
    expect(content.prompts).toBe(15);
  });
  it('shows 50 tools: speech to text, the Website maker and the Slide maker are off (the background remover is on since group 11)', () => {
    expect(manifest.tools.filter(t => t.status === 'off').map(t => t.id).sort()).toEqual(['sitemaker', 'slides', 'stt']);
    expect(shown).toHaveLength(50);
  });
  it('gives every shown tool exactly one route, an off tool none, and every route is unique', () => {
    for (const t of shown) expect(routes[t.id]).toBe(t.route);
    for (const t of manifest.tools.filter(x => x.status === 'off')) {
      expect(routes[t.id]).toBeUndefined();
      expect(Object.values(routes)).not.toContain(t.route);
    }
    const values = Object.values(routes);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toHaveLength(114);
  });
});

describe('guide coverage', () => {
  const guides = content.guides as { slug: string; tool: string }[];
  it('gives every shown tool at least one guide written for it, listed in its manifest entry', () => {
    for (const t of shown) {
      const own = guides.filter(g => g.tool === t.id).map(g => g.slug);
      expect(own.length, `${t.id} has no guide`).toBeGreaterThan(0);
      for (const s of own) expect(t.guides, `${t.id} does not list ${s}`).toContain(s);
    }
  });
  it('lists only guides that exist, each with its own route', () => {
    const slugs = new Set(guides.map(g => g.slug));
    for (const t of manifest.tools) for (const s of t.guides) {
      expect(slugs.has(s), `${t.id} lists missing guide ${s}`).toBe(true);
      expect(routes[`guide-${s}`]).toBe(`/guides/${s}`);
    }
  });
});

// A catalogue-size statement ("51 tools", "51 free browser tools"). A coverage fact about a subset
// ("26 tools have no guide yet") is not one, so it is skipped; any other "N tools" must equal the registry count.
const CATALOGUE = /\b(\d{2,3})\s+(?:free\s+)?(?:browser\s+)?tools\b(?!\s+(?:have|has|are|still|lack|need)\s+(?:no|not|yet|without|missing)\b|\s+(?:without|lacking|missing)\b)/gi;
const catalogueCounts = (text: string) => [...text.matchAll(CATALOGUE)].map(m => Number(m[1]));

describe('catalogue-count matcher', () => {
  it('flags a wrong catalogue size and skips coverage facts', () => {
    expect(catalogueCounts('Samar has 50 tools.')).toEqual([50]);
    expect(catalogueCounts('51 free browser tools · 26 guides')).toEqual([51]);
    expect(catalogueCounts('26 tools have no guide yet')).toEqual([]);
    expect(catalogueCounts('12 tools without a guide')).toEqual([]);
  });
});

describe('no stale counts in text', () => {
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'content/guides')).map(f => `content/guides/${f}`),
    ...fs.readdirSync(path.join(ROOT, 'content/blog')).map(f => `content/blog/${f}`),
    ...fs.readdirSync(path.join(ROOT, 'content/legal')).map(f => `content/legal/${f}`),
    'README.md', 'messages/en.json',
  ];
  it.each(files)('%s states only the registry tool count', f => {
    const counts = catalogueCounts(read(f));
    for (const n of counts) expect(n, `${f} says ${n} tools`).toBe(shown.length);
  });
  it('kit/README.md, about the demo extract, states the demo total', () => {
    for (const n of catalogueCounts(read('kit/README.md'))) expect(n).toBe(inDemo.length);
  });
  it('the demo meta description matches the registry', () => {
    // Parse the document so strings inside <script> are not read as markup. The demo has no
    // <meta name="description">; its description lives in <meta name="claude:search">, so both are read.
    const doc = new JSDOM(read('kit/demo/tools-demo.html')).window.document;
    const metas = [...doc.head.querySelectorAll('meta[name="description"], meta[name="claude:search"], meta[property="og:description"]')];
    const counts = metas.flatMap(m => catalogueCounts(m.getAttribute('content') ?? ''));
    expect(counts.length).toBeGreaterThan(0);
    for (const n of counts) expect(n).toBe(inDemo.length);
  });
});

// 2026-12-21: /blog/pdf-deadline-no-upload shipped without a routes.json entry, so the sitemap left it out.
it('every guide and post has its route in manifest/routes.json (the sitemap reads it)', () => {
  const listed = new Set(Object.values(routes));
  const missing = [...content.guides.map(g => `/guides/${(g as { slug: string }).slug}`), ...content.posts.map(p => `/blog/${(p as { slug: string }).slug}`)].filter(r => !listed.has(r));
  expect(missing).toEqual([]);
});
