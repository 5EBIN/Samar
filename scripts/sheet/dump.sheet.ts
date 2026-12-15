// Writes each option of the contact-sheet briefs as a standalone page (fonts from node_modules, for screenshots
// only), plus a manifest with each option's fingerprint. OUT defaults to /tmp/sheet. Twelve options per brief: the
// first six, then More options once (the session's fingerprints avoided).
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { fpText } from '@/engines/sitegen/compose';
import { exportDoc } from '@/engines/sitegen/gen';
import { generate, nextSeed, seenWith } from '@/tools/uigen/tool';
import { CAFE, CLINIC } from '../../tests/fixtures/uigen-full-briefs';

const OUT = process.env.SHEET_OUT || '/tmp/sheet';
const fontDir = (p: string) => resolve('node_modules/@fontsource', p, 'files');
const FACES = ([['DM Sans', 'dm-sans', [400, 500, 600, 700]], ['DM Serif Display', 'dm-serif-display', [400]], ['Space Grotesk', 'space-grotesk', [500, 700]], ['IBM Plex Mono', 'ibm-plex-mono', [400, 500]]] as const)
  .flatMap(([fam, dir, ws]) => ws.map(w => { const f = readdirSync(fontDir(dir)).find(n => n === `${dir}-latin-${w}-normal.woff2`)!; return `@font-face{font-family:'${fam}';font-weight:${w};src:url(file://${join(fontDir(dir), f)}) format('woff2')}`; })).join('');

it('dump', () => {
  const sets = (process.env.SHEET_SETS || 'clinic,cafe').split(',');
  const man: Record<string, { file: string; fp: string; secs: number }[]> = {};
  for (const name of sets) {
    const b = name.startsWith('clinic') ? CLINIC : CAFE, dark = name.endsWith('-dark');
    const o = { ...b.opts, dark };
    const g1 = generate(o, b.extra), g2 = generate({ ...o, seed: nextSeed(o.seed) }, b.extra, null, seenWith(new Set(), g1));
    mkdirSync(join(OUT, name), { recursive: true });
    man[name] = [...g1.results, ...g2.results].map((r, i) => {
      const file = join(OUT, name, `${String(i + 1).padStart(2, '0')}.html`);
      writeFileSync(file, exportDoc(g1.content, r.page, FACES));
      return { file, fp: fpText(r.fp, r.order), secs: r.cand.secs.length };
    });
    console.log(name, g1.info, '|', g2.info);
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(man, null, 1));
});
