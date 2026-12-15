// Writes Website maker sites for the contact-sheet briefs (group 11, part 6): every page of a few home options, with
// fonts from node_modules (screenshots only). OUT defaults to /tmp/site. SITE_PICKS picks the home options (0-5).
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { fpText } from '@/engines/sitegen/compose';
import { content, exportDoc } from '@/engines/sitegen/gen';
import { renderSite, siteDesigns, type SiteIn } from '@/engines/sitegen/site';
import { CAFE, CLINIC } from '../../tests/fixtures/uigen-full-briefs';

const OUT = process.env.SITE_OUT || '/tmp/site';
const fontDir = (p: string) => resolve('node_modules/@fontsource', p, 'files');
const FACES = ([['DM Sans', 'dm-sans', [400, 500, 600, 700]], ['DM Serif Display', 'dm-serif-display', [400]], ['Space Grotesk', 'space-grotesk', [500, 700]], ['IBM Plex Mono', 'ibm-plex-mono', [400, 500]]] as const)
  .flatMap(([fam, dir, ws]) => ws.map(w => { const f = readdirSync(fontDir(dir)).find(n => n === `${dir}-latin-${w}-normal.woff2`)!; return `@font-face{font-family:'${fam}';font-weight:${w};src:url(file://${join(fontDir(dir), f)}) format('woff2')}`; })).join('');

export const SITE_EXTRAS: Record<'clinic' | 'cafe', SiteIn['extras']> = {
  clinic: [{ head: 'How a visit works', lines: ['1. Book online or call before noon', '2. Check in at the front desk with your Emirates ID', '3. See a doctor, usually within 15 minutes'], page: 'home', type: 'steps' },
    { head: 'Insurance', lines: ['We accept most major insurance cards. Bring your card to every visit.'], page: 'faq', type: 'policy' }],
  cafe: [{ head: 'Our story', lines: ['We started roasting in a garage in 2019 and opened this café two years later.', 'Everything on the counter is baked here each morning.'], page: 'about', type: 'story' }],
};
it('dump sites', () => {
  const picks = (process.env.SITE_PICKS || '0,1').split(',').map(Number);
  const man: Record<string, { fp: string; pages: string[] }[]> = {};
  for (const name of ['clinic', 'cafe'] as const) {
    const b = name === 'clinic' ? CLINIC : CAFE;
    const c = content({ ...b.opts, extra: b.extra });
    const d = siteDesigns({ brief: b.opts, extras: SITE_EXTRAS[name], privacy: true }, c);
    man[name] = picks.map(i => {
      const s = renderSite(d, i), dir = join(OUT, name, `o${i + 1}`);
      mkdirSync(dir, { recursive: true });
      for (const pg of s.pages) writeFileSync(join(dir, `${pg.slug}.html`), exportDoc(s.content, pg.page, FACES));
      return { fp: fpText(s.home.fp, s.home.order), pages: s.pages.map(pg => `${pg.slug} (${pg.title})`) };
    });
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(man, null, 1));
  console.log(JSON.stringify(man, null, 1));
});
