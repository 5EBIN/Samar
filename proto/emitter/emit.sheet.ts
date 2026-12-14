// PROTOTYPE runner: for the contact-sheet briefs (12 options each) plus an injection brief, writes the HTML export
// and React and Vue projects (sources only) under OUT, and a manifest. Run with scripts/proto/vitest.config.ts.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { it } from 'vitest';
import { fpText } from '@/tools/uigen/compose';
import { exportDoc } from '@/tools/uigen/gen';
import { generate, nextSeed, seenWith } from '@/tools/uigen/tool';
import { CAFE, CLINIC } from '../../tests/fixtures/uigen-full-briefs';
import { emitReact, emitVue, type Project } from './emit';

const OUT = process.env.PROTO_OUT || '/tmp/proto';
const fontDir = (p: string) => resolve('node_modules/@fontsource', p, 'files');
const FACES = ([['DM Sans', 'dm-sans', [400, 500, 600, 700]], ['DM Serif Display', 'dm-serif-display', [400]], ['Space Grotesk', 'space-grotesk', [500, 700]], ['IBM Plex Mono', 'ibm-plex-mono', [400, 500]]] as const)
  .flatMap(([fam, dir, ws]) => ws.map(w => { const f = readdirSync(fontDir(dir)).find(n => n === `${dir}-latin-${w}-normal.woff2`)!; return `@font-face{font-family:'${fam}';font-weight:${w};src:url(file://${join(fontDir(dir), f)}) format('woff2')}`; })).join('');

const write = (dir: string, p: Project) => { for (const [f, s] of Object.entries(p.files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), s); } };
const hash = (p: Project) => createHash('sha256').update(JSON.stringify(Object.entries(p.files).sort())).digest('hex');

const EVIL = { ...CAFE, opts: { ...CAFE.opts, name: 'Evil <script>alert(1)</script> {{ 7*7 }} ${x}', tag: '{t.constructor} </template><img src=x onerror=alert(1)>', sub: '`${process}` {{constructor.constructor("alert(1)")()}}' } };

it('emit', () => {
  const man: Record<string, unknown>[] = [];
  for (const [name, b] of [['clinic', CLINIC], ['cafe', CAFE], ['evil', EVIL]] as const) {
    const g1 = generate(b.opts, b.extra), g2 = generate({ ...b.opts, seed: nextSeed(b.opts.seed) }, b.extra, null, seenWith(new Set(), g1));
    const rs = name === 'evil' ? g1.results.slice(0, 2) : [...g1.results, ...g2.results];
    rs.forEach((r, i) => {
      const id = `${name}-${String(i + 1).padStart(2, '0')}`, d = join(OUT, id);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'export.html'), exportDoc(g1.content, r.page, FACES));
      const css = FACES + r.page.css;
      const re = emitReact(r.page.tree, css, g1.content.name), vu = emitVue(r.page.tree, css, g1.content.name);
      const re2 = emitReact(r.page.tree, css, g1.content.name), vu2 = emitVue(r.page.tree, css, g1.content.name);
      write(join(d, 'react'), re); write(join(d, 'vue'), vu);
      man.push({ id, fp: fpText(r.fp, r.order), parts: re.parts, components: re.components, dedupHits: re.dedupHits,
        deterministic: hash(re) === hash(re2) && hash(vu) === hash(vu2),
        lines: { react: Object.values(re.files).join('').split('\n').length, vue: Object.values(vu.files).join('').split('\n').length } });
    });
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(man, null, 1));
  console.log(man.length, 'pages');
});
