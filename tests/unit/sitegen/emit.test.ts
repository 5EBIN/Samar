// Website maker React and Vue exports (round 12, part 2): what the projects hold. Building and drawing them is in
// tests/e2e/export-frameworks.spec.ts.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readyToDeploy, sourceProject, zipProject, type EmitInput, type Files } from '@/engines/sitegen/emit';
import { FONT_LICENCES } from '@/engines/sitegen/font-licences';
import { content, iconNotice, toCsv } from '@/engines/sitegen/gen';
import { OUTPUT_LICENCE } from '@/engines/sitegen/pack';
import { renderSite, siteDesigns, siteHead, type Built } from '@/engines/sitegen/site';
import { toHtml } from '@/engines/sitegen/vdom';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

const built = (b: typeof CLINIC, pick = 0) => renderSite(siteDesigns({ brief: b.opts, privacy: true }, content({ ...b.opts, extra: b.extra })), pick);
const input = (b: Built): EmitInput => ({
  name: b.content.name, licence: OUTPUT_LICENCE, csv: toCsv(b.content), notices: [FONT_LICENCES['DM Sans']!],
  fonts: [{ family: 'DM Sans', style: 'normal', weight: '400', range: '', file: 'dm-sans-400-normal.woff2', bytes: new Uint8Array([1, 2, 3]) }],
  versions: { react: '19.3.1', vue: '3.5.47', vite: '8.4.4', pluginReact: '6.3.1', pluginVue: '6.1.1' },
  pages: b.pages.map(pg => ({ slug: pg.slug, title: pg.meta.title, description: pg.meta.description, css: pg.page.css, tree: pg.page.tree, head: siteHead(b, pg), notice: iconNotice(toHtml(pg.page.tree)) })),
});
const RT = { file: 'runtime.js', bytes: new Uint8Array([9]), licence: 'MIT' };
const text = (f: Files, k: string) => { const v = f[k]; return typeof v === 'string' ? v : new TextDecoder().decode(v); };
const code = (f: Files) => Object.entries(f).filter(([k]) => /\.(jsx|vue|js)$/.test(k) && k !== 'content.js' && !k.startsWith('vendor/')).map(([k]) => text(f, k)).join('\n');

describe('React and Vue exports: files', () => {
  for (const [name, b] of [['clinic', CLINIC], ['cafe', CAFE]] as const) {
    const s = built(b), x = input(s);
    it(`${name}: the source projects are Vite projects with pinned versions, one page per entry`, async () => {
      for (const fw of ['react', 'vue'] as const) {
        const f = await sourceProject(fw, x);
        const pkg = JSON.parse(text(f, 'package.json'));
        expect(pkg.scripts).toEqual({ dev: 'vite', build: 'vite build', preview: 'vite preview' });
        expect(pkg.license).toBe('CC0-1.0');
        expect(Object.values({ ...pkg.dependencies, ...pkg.devDependencies }).every(v => /^\d+\.\d+\.\d+$/.test(v as string))).toBe(true);
        for (const p of s.pages) {
          expect(Object.keys(f)).toContain(`${p.slug}.html`);
          expect(text(f, 'vite.config.js')).toContain(`${JSON.stringify(p.slug)}: resolve(root, ${JSON.stringify(p.slug + '.html')})`);
        }
        expect(text(f, 'README.md')).toMatch(/npm install[\s\S]*npm run dev[\s\S]*npm run build/);
      }
    });
    it(`${name}: words and links live in content.json under named fields; lists are arrays drawn with map / v-for`, async () => {
      const r = await sourceProject('react', x), v = await sourceProject('vue', x);
      const data = JSON.parse(text(r, 'src/content.json'));
      expect(Object.keys(data)).toEqual(s.pages.map(p => p.slug));
      const flat = JSON.stringify(data);
      for (const field of ['"heading"', '"href"', '"link"', '"text"']) expect(flat).toContain(field);
      expect(code(r)).toMatch(/\.map\(\(item, i\) =>/);
      expect(code(v)).toMatch(/v-for="\(item, i\) in c\./);
      // The user's words are data only: the business name and the hero line appear in content.json, never in code.
      for (const w of [s.content.name, s.content.tag].filter(t => t.length > 6)) {
        expect(flat).toContain(JSON.stringify(w).slice(1, -1));
        expect(code(r)).not.toContain(w);
        expect(code(v)).not.toContain(w);
      }
      expect(text(v, 'src/content.json')).toBe(text(r, 'src/content.json'));
    });
    it(`${name}: ready to deploy is classic scripts only, components as createElement / h() calls`, () => {
      for (const fw of ['react', 'vue'] as const) {
        const f = readyToDeploy(fw, x, RT);
        for (const p of s.pages) {
          const h = text(f, `${p.slug}.html`);
          expect([...h.matchAll(/<script\b[^>]*>/g)].map(m => m[0]).filter(t => !t.includes('ld+json'))).toEqual(['<script src="vendor/runtime.js">', '<script src="content.js">', '<script src="app.js">']);
          expect(h).not.toMatch(/type="module"|https?:\/\/(?!schema\.org)[^"]*\.js/);
        }
        const app = text(f, 'app.js');
        expect(app).toContain(fw === 'react' ? 'var h = React.createElement;' : 'var h = Vue.h;');
        expect(app).not.toMatch(/\beval\s*\(|new\s+Function|innerHTML|dangerouslySetInnerHTML|v-html|template:/);
        expect(text(f, 'content.js')).toMatch(/^\/\/ Your site's text and links[\s\S]*window\.LOCALKIT_CONTENT = \{/);
      }
    });
    it(`${name}: fonts are files with @font-face; NOTICE carries the font and icon licences; output is CC0`, async () => {
      for (const f of [await sourceProject('react', x), readyToDeploy('vue', x, RT)]) {
        const fontKey = Object.keys(f).find(k => k.endsWith('fonts/dm-sans-400-normal.woff2'));
        expect(fontKey).toBeTruthy();
        expect(Object.entries(f).some(([k, v]) => k.endsWith('.css') && typeof v === 'string' && v.includes("@font-face{font-family:'DM Sans'"))).toBe(true);
        expect(text(f, 'NOTICE.txt')).toContain('SIL Open Font License, Version 1.1');
        expect(text(f, 'LICENSE.txt')).toContain('CC0 1.0');
        expect(text(f, 'content.csv')).toBe(toCsv(s.content));
        expect(text(f, 'README.md')).toContain('Localkit does not host your site and never uploads anything');
      }
    });
    it(`${name}: no drop targets in any export`, async () => {
      for (const f of [await sourceProject('react', x), await sourceProject('vue', x), readyToDeploy('react', x, RT), readyToDeploy('vue', x, RT)])
        for (const k of Object.keys(f)) expect(text(f, k), k).not.toMatch(/data-slot|lk-slot/);
    });
    it(`${name}: the same input gives the same zip`, async () => {
      expect(zipProject(await sourceProject('vue', x))).toEqual(zipProject(await sourceProject('vue', input(built(b)))));
      expect(zipProject(readyToDeploy('react', x, RT))).toEqual(zipProject(readyToDeploy('react', input(built(b)), RT)));
    });
  }
  it('the font licences match the installed @fontsource packages', () => {
    const dirs: Record<string, string> = { 'DM Sans': 'dm-sans', 'DM Serif Display': 'dm-serif-display', 'IBM Plex Mono': 'ibm-plex-mono', 'Space Grotesk': 'space-grotesk' };
    for (const [fam, dir] of Object.entries(dirs)) expect(FONT_LICENCES[fam]).toBe(fs.readFileSync(`node_modules/@fontsource/${dir}/LICENSE`, 'utf8').replace(/\r\n/g, '\n').trim());
  });
});
