// The Website maker's React and Vue downloads (round 12, part 2). Everything happens on this device: the project is built
// from the site in memory, formatted with Prettier (loaded only when one of these downloads is asked for), and saved as a zip.
// "Ready to deploy" carries the pinned React or Vue runtime, read from this site's own /vendor files.
import runtimes from '@/lib/export-runtimes.json';
import { readyToDeploy, sourceProject, zipProject, type EmitInput, type Framework } from '@/engines/sitegen/emit';
import { FONT_LICENCES } from '@/engines/sitegen/font-licences';
import { familiesOf, fontFiles } from '@/engines/sitegen/fonts';
import { iconNotice, toCsv } from '@/engines/sitegen/gen';
import { LUCIDE_NOTICE, LUCIDE_VERSION } from '@/engines/sitegen/icon-data';
import { OUTPUT_LICENCE } from '@/engines/sitegen/pack';
import { siteHead, type Built } from '@/engines/sitegen/site';
import { toHtml } from '@/engines/sitegen/vdom';

export const VERSIONS = { react: runtimes.react.version, vue: runtimes.vue.version, vite: '8.4.4', pluginReact: '6.3.1', pluginVue: '6.1.1' } as const;

/** Prettier, on first use only. React needs the JS parsers (about 660 KB with Prettier itself);
 *  Vue also needs the HTML plugin for .vue files (about 160 KB more), so that loads only for Vue. */
const prettier: Partial<Record<Framework, Promise<(code: string, file: string) => Promise<string>>>> = {};
export function formatter(fw: Framework): Promise<(code: string, file: string) => Promise<string>> {
  prettier[fw] ??= Promise.all([import('prettier/standalone'), import('prettier/plugins/babel'), import('prettier/plugins/estree'), fw === 'vue' ? import('prettier/plugins/html') : null])
    .then(([p, babel, estree, html]) => async (code: string, file: string) => {
      const parser = file.endsWith('.json') ? 'json' : file.endsWith('.vue') ? 'vue' : 'babel';
      // htmlWhitespaceSensitivity 'strict': Prettier adds no whitespace between elements, so the DOM stays as made.
      return p.format(code, { parser, plugins: [babel, estree as never, ...(html ? [html] : [])], printWidth: 100, singleQuote: true, htmlWhitespaceSensitivity: 'strict' });
    })
    .catch(e => { delete prettier[fw]; throw e; });
  return prettier[fw]!;
}

/** The emitter's input for a built site: its pages, the fonts it uses (as files), notices and licence. */
export async function emitInput(b: Built): Promise<EmitInput> {
  const p0 = b.pages[0]!.page, families = familiesOf(p0.F.hd, p0.F.bd, p0.F.ui ?? '');
  const fonts = await fontFiles(document, families);
  const pages = b.pages.map(pg => ({ slug: pg.slug, title: pg.meta.title, description: pg.meta.description, css: pg.page.css, tree: pg.page.tree,
    head: siteHead(b, pg), notice: iconNotice(toHtml(pg.page.tree)) }));
  const icons = pages.some(p => p.notice);
  const notices = [...new Set(fonts.map(f => f.family))].sort().map(f => `Font: ${f} (fonts/ folder)\n\n${FONT_LICENCES[f] ?? 'SIL Open Font License 1.1'}`);
  if (icons) notices.push(`Icons: Lucide ${LUCIDE_VERSION} (https://lucide.dev)\n\n${LUCIDE_NOTICE}`);
  return { name: b.content.name || 'My site', pages, fonts, versions: VERSIONS, notices, licence: OUTPUT_LICENCE, csv: '﻿' + toCsv(b.content) };
}

async function runtime(fw: Framework) {
  const r = fw === 'react' ? runtimes.react : runtimes.vue;
  const get = async (u: string) => {
    const res = await fetch(u, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Could not read the ${fw === 'react' ? 'React' : 'Vue'} files from this site. Check your connection and try again.`);
    return new Uint8Array(await res.arrayBuffer());
  };
  const [bytes, lic] = await Promise.all([get(r.file), get(r.licence)]);
  return { file: r.file.split('/').pop()!, bytes, licence: new TextDecoder().decode(lic) };
}

/** One download: the source project or the ready-to-deploy site, as a zip. */
export async function frameworkZip(fw: Framework, kind: 'source' | 'ready', b: Built, base: string): Promise<{ name: string; bytes: Uint8Array; files: number }> {
  const x = await emitInput(b);
  const files = kind === 'source' ? await sourceProject(fw, x, await formatter(fw)) : readyToDeploy(fw, x, await runtime(fw));
  return { name: `${base}-${fw}-${kind === 'source' ? 'source' : 'ready'}.zip`, bytes: zipProject(files), files: Object.keys(files).length };
}
