// Sebin, 2026-12-11: the background remover and speech to text stay off. 2026-12-15 (group 11): the background remover
// is on (u2netp), so speech to text is the one switched-off tool; every count, search, home drop-zone suggestion, guide
// "Do it now" card and cross-tool hand-off leaves it out.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { allTools, routes, toolById, tools } from '@/lib/registry';
import { suggestFor } from '@/lib/suggest';
import { flags } from '@/lib/flags';
import { read, readJson } from '../helpers';

// The Website maker (group 11 part 6) and the Slide maker sit behind their flags (lib/flags.ts). Sebin switched the Slide
// maker on 2026-12-17 and the Website maker on 2026-12-18 ("turn them on"); a tool whose flag is on is public and every
// rule here applies to the other off tools only.
const OFF = [...(flags.sitemaker ? [] : ['sitemaker']), ...(flags.slides ? [] : ['slides']), 'stt'];
const publicIds = new Set(tools.map(t => t.id));

describe('switched-off tools', () => {
  it('are in the manifest but not in the public registry, so not in search, nav or counts', () => {
    expect(allTools.filter(t => t.status === 'off').map(t => t.id).sort()).toEqual(OFF);
    for (const id of OFF) { expect(toolById(id)).toBeUndefined(); expect(routes[id]).toBeUndefined(); }
    expect(read('app/layout.tsx')).toMatch(/const navTools: NavTool\[\] = tools\.map/); // search and nav read the public list
  });
  it('are never offered by the home drop-zone', () => {
    const img = suggestFor('image/png', 'cat.png', publicIds);
    expect(img).toContain('imgcompress');
    expect(img).toContain('bgremove'); // on since group 11
    // Audio's only tool is off, so the fallback tools are offered instead of nothing.
    const audio = suggestFor('audio/wav', 'memo.wav', publicIds);
    expect(audio.length).toBeGreaterThan(0);
    expect(audio).not.toContain('stt');
    for (const [t, n] of [['application/pdf', 'a.pdf'], ['', 'a.csv'], ['', 'a.xlsx'], ['', 'a.json'], ['', 'a.txt'], ['video/mp4', 'v.mp4']] as const)
      for (const id of suggestFor(t, n, publicIds)) expect(publicIds.has(id), `${n}: ${id}`).toBe(true);
  });
  it('get no guide or "Do it now" card, and no content links to them', () => {
    const c = readJson<{ guides: { tool: string; html: string }[]; posts: { tool: string; html: string }[] }>('.generated/content.json');
    for (const g of [...c.guides, ...c.posts]) expect(OFF).not.toContain(g.tool);
    const offRoutes = allTools.filter(t => OFF.includes(t.id)).map(t => t.route); // a tool whose flag is on may have guides
    for (const g of [...c.guides, ...c.posts]) for (const r of offRoutes) expect(g.html).not.toContain(`href="${r}"`);
  });
  it('cannot be a hand-off target: tools link to other tools only through the public routes', () => {
    const out = execFileSync('grep', ['-rhoE', "routes\\.[a-z0-9]+|routes\\[['\"][a-z0-9]+['\"]\\]", 'tools', 'components', 'app'], { encoding: 'utf8' });
    const targets = [...new Set(out.split('\n').filter(Boolean).map(s => s.replace(/routes\.|routes\[|['"\]]/g, '')))];
    expect(targets.length).toBeGreaterThan(0);
    for (const id of targets) { expect(OFF).not.toContain(id); expect(routes[id], id).toBeDefined(); }
  });
  it('the launch post takes its tool count from the registry', () => {
    expect(read('content/blog/introducing-localkit.mdx')).toContain('{{toolCount}} tools that never upload your files');
    const post = readJson<{ posts: { slug: string; title: string }[] }>('.generated/content.json').posts.find(p => p.slug === 'introducing-localkit');
    expect(post?.title).toBe(`Introducing Localkit: ${tools.length} tools that never upload your files`);
  });
});
