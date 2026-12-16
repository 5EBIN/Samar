// Writes the Website maker's exports for the clinic and café briefs (round 12, part 2) for tests/e2e/export-frameworks.spec.ts:
// for each, the HTML export and the four React / Vue projects, unzipped, plus each zip made twice. Fonts come from
// node_modules (the same woff2 files the site serves); the React and Vue runtimes from public/vendor (npm run build or
// node scripts/vendor.mjs first). OUT defaults to /tmp/fw. Not part of the unit suite.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { format } from 'prettier';
import { it } from 'vitest';
import { readyToDeploy, sourceProject, zipProject, type EmitFont, type EmitInput, type Files } from '@/engines/sitegen/emit';
import { FONT_LICENCES } from '@/engines/sitegen/font-licences';
import { faceCss, familiesOf, toBase64 } from '@/engines/sitegen/fonts';
import { content, iconNotice, toCsv } from '@/engines/sitegen/gen';
import { OUTPUT_LICENCE, siteEntries } from '@/engines/sitegen/pack';
import { renderSite, siteDesigns, siteHead, type Built } from '@/engines/sitegen/site';
import { toHtml } from '@/engines/sitegen/vdom';
import runtimes from '@/lib/export-runtimes.json';
import { CAFE, CLINIC } from '../../tests/fixtures/uigen-full-briefs';
import { SITE_EXTRAS } from './site.sheet';

const OUT = process.env.FW_OUT || '/tmp/fw';
const DIRS: Record<string, string> = { 'DM Sans': 'dm-sans', 'DM Serif Display': 'dm-serif-display', 'Space Grotesk': 'space-grotesk', 'IBM Plex Mono': 'ibm-plex-mono' };
const WEIGHTS: Record<string, number[]> = { 'DM Sans': [400, 500, 600, 700], 'DM Serif Display': [400], 'Space Grotesk': [500, 700], 'IBM Plex Mono': [400, 500] };
/** The latin faces the site serves (app/globals.css imports the @fontsource latin files). */
function fonts(b: Built): EmitFont[] {
  const p = b.pages[0]!.page;
  return familiesOf(p.F.hd, p.F.bd, p.F.ui ?? '').flatMap(fam => (WEIGHTS[fam] ?? []).map(w => {
    const dir = resolve('node_modules/@fontsource', DIRS[fam]!, 'files'), f = readdirSync(dir).find(n => n === `${DIRS[fam]}-latin-${w}-normal.woff2`)!;
    return { family: fam, style: 'normal', weight: String(w), range: '', file: `${DIRS[fam]}-${w}-normal.woff2`, bytes: new Uint8Array(readFileSync(join(dir, f))) };
  }));
}
function input(b: Built): EmitInput {
  const fs0 = fonts(b);
  const pages = b.pages.map(pg => ({ slug: pg.slug, title: pg.meta.title, description: pg.meta.description, css: pg.page.css, tree: pg.page.tree, head: siteHead(b, pg), notice: iconNotice(toHtml(pg.page.tree)) }));
  return { name: b.content.name, pages, fonts: fs0, notices: [...new Set(fs0.map(f => f.family))].map(f => FONT_LICENCES[f]!), licence: OUTPUT_LICENCE, csv: toCsv(b.content),
    versions: { react: runtimes.react.version, vue: runtimes.vue.version, vite: '8.4.4', pluginReact: '6.3.1', pluginVue: '6.1.1' } };
}
const write = (dir: string, files: Files | [string, Uint8Array][]) => {
  rmSync(dir, { recursive: true, force: true });
  for (const [k, v] of Array.isArray(files) ? files : Object.entries(files)) {
    mkdirSync(dirname(join(dir, k)), { recursive: true });
    writeFileSync(join(dir, k), v);
  }
};
const fmt = (code: string, file: string) => format(code, { parser: file.endsWith('.json') ? 'json' : file.endsWith('.vue') ? 'vue' : 'babel', printWidth: 100, singleQuote: true, htmlWhitespaceSensitivity: 'strict' });
const rt = (fw: 'react' | 'vue') => {
  const r = fw === 'react' ? runtimes.react : runtimes.vue;
  return { file: r.file.split('/').pop()!, bytes: new Uint8Array(readFileSync(join('public', r.file))), licence: readFileSync(join('public', r.licence), 'utf8') };
};
/** Pages with injection strings in the visible text (part 2: they must stay text). */
export const INJECT = ['<img src=x onerror=alert(1)>', '{{ constructor.constructor("alert(1)")() }}', '${alert(1)}', "</script><script>alert(1)</script>"];

it('dump framework exports', { timeout: 300_000 }, async () => {
  const man: Record<string, { pages: string[]; zips: Record<string, [string, string]> }> = {};
  for (const name of ['clinic', 'cafe', 'inject'] as const) {
    const b0 = name === 'clinic' || name === 'inject' ? CLINIC : CAFE;
    const opts = name === 'inject' ? { ...b0.opts, name: INJECT[0]!, tag: INJECT[1]!, sub: INJECT[2]! + ' ' + INJECT[3]! } : b0.opts;
    const c = content({ ...opts, extra: b0.extra });
    const b = renderSite(siteDesigns({ brief: opts, extras: SITE_EXTRAS[name === 'cafe' ? 'cafe' : 'clinic'], privacy: true }, c), 0);
    const x = input(b), dir = join(OUT, name);
    // The HTML export with the same fonts as files, so every version draws with the same bytes.
    const faces = x.fonts.map(f => faceCss(f, toBase64(f.bytes))).join('');
    write(join(dir, 'html'), siteEntries(b, { fontFaces: faces, inlineMax: Infinity }).files);
    const zips: Record<string, [string, string]> = {};
    for (const fw of ['react', 'vue'] as const) {
      const src = await sourceProject(fw, x, fmt), ready = readyToDeploy(fw, x, rt(fw));
      write(join(dir, `${fw}-src`), src);
      write(join(dir, `${fw}-ready`), ready);
      const sha = async (f: Files) => createHash('sha256').update(zipProject(f)).digest('hex');
      zips[`${fw}-src`] = [await sha(src), await sha(await sourceProject(fw, input(b), fmt))];
      zips[`${fw}-ready`] = [await sha(ready), await sha(readyToDeploy(fw, input(b), rt(fw)))];
    }
    man[name] = { pages: b.pages.map(p => p.slug), zips };
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(man, null, 2));
});
