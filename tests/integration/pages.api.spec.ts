import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';
import { INLINE_SCRIPT_HASHES } from '../../scripts/postbuild-check.mjs';

// Stands in for check.mjs site until the pre-launch gate: parse every built page.
// Switched-off tools (status "off") have no page, so they are left out.
const tools = (JSON.parse(fs.readFileSync('manifest/tools.json', 'utf8')).tools as { name: string; route: string; status: string }[]).filter(t => t.status !== 'off');
const toolByRoute = new Map(tools.map(t => [t.route, t]));
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:4173').replace(/\/$/, '');

test('every page in the sitemap is well formed', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]!).pathname);
  expect(paths.length).toBeGreaterThan(80);
  for (const t of tools) expect(paths).toContain(t.route);
  const problems: string[] = [];
  for (const p of paths) {
    const r = await request.get(p);
    if (r.status() !== 200) { problems.push(`${p}: status ${r.status()}`); continue; }
    const doc = new JSDOM(await r.text()).window.document;
    const h1s = doc.querySelectorAll('h1');
    if (h1s.length !== 1) problems.push(`${p}: ${h1s.length} h1 elements`);
    const title = doc.title.trim();
    if (!title) problems.push(`${p}: empty title`);
    const tool = toolByRoute.get(p);
    if (tool && !title.includes(tool.name)) problems.push(`${p}: title "${title}" lacks "${tool.name}"`);
    if (tool && h1s[0]?.textContent?.trim() !== tool.name) problems.push(`${p}: h1 is not the tool name`);
    const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
    if (canonical !== SITE + (p === '/' ? '' : p) && canonical !== SITE + p) problems.push(`${p}: canonical ${canonical}`);
    for (const lang of ['en', 'x-default'])
      if (!doc.querySelector(`link[rel="alternate"][hreflang="${lang}"]`)) problems.push(`${p}: no hreflang ${lang}`);
    if (!doc.querySelector('meta[name="description"]')?.getAttribute('content')) problems.push(`${p}: no meta description`);
    for (const s of doc.querySelectorAll('script:not([src])')) {
      const type = s.getAttribute('type') ?? '';
      if (/^application\/(?:ld\+)?json$/.test(type) || !s.textContent?.trim()) continue;
      const h = crypto.createHash('sha256').update(s.textContent).digest('base64');
      if (!INLINE_SCRIPT_HASHES.has(h)) problems.push(`${p}: inline script sha256-${h}`);
    }
  }
  expect(problems).toEqual([]);
});
