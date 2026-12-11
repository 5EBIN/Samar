// Decision 7 (2026-12-11): every count comes from the registry. 51 tools and 26 guides today.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, read, readJson } from '../helpers';

const manifest = readJson<{ tools: { id: string; route: string; guides: string[] }[] }>('manifest/tools.json');
const routes = readJson<Record<string, string>>('manifest/routes.json');
const content = readJson<{ guides: unknown[]; posts: unknown[]; legal: unknown[]; prompts: number }>('.generated/content.json');

describe('registry counts', () => {
  it('has 51 tools, 26 guides, 3 posts, 2 legal pages and 15 prompts', () => {
    expect(manifest.tools).toHaveLength(51);
    expect(content.guides).toHaveLength(26);
    expect(content.posts).toHaveLength(3);
    expect(content.legal).toHaveLength(2);
    expect(content.prompts).toBe(15);
  });
  it('gives every tool exactly one route, and every route is unique', () => {
    for (const t of manifest.tools) expect(routes[t.id]).toBe(t.route);
    const values = Object.values(routes);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toHaveLength(85);
  });
});

describe('no stale counts in text', () => {
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'content/guides')).map(f => `content/guides/${f}`),
    ...fs.readdirSync(path.join(ROOT, 'content/blog')).map(f => `content/blog/${f}`),
    ...fs.readdirSync(path.join(ROOT, 'content/legal')).map(f => `content/legal/${f}`),
    'README.md', 'kit/README.md', 'messages/en.json',
  ];
  it.each(files)('%s states only the registry tool count', f => {
    const counts = [...read(f).matchAll(/\b(\d{2,3})\s+(?:free\s+)?(?:browser\s+)?tools\b/gi)].map(m => Number(m[1]));
    for (const n of counts) expect(n, `${f} says ${n} tools`).toBe(manifest.tools.length);
  });
  it('the demo meta description matches the registry', () => {
    const m = /<meta name="description" content="([^"]*)"/.exec(read('kit/demo/tools-demo.html'));
    const n = /(\d+) (?:free )?(?:browser )?tools/.exec(m?.[1] ?? '');
    expect(Number(n?.[1])).toBe(manifest.tools.length);
  });
});
