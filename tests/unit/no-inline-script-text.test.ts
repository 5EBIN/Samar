// 2026-12-21: JSON-LD rendered as <script type="application/ld+json"> in the React tree blanked pages on client-side
// navigation, because React then writes the script's text and the Trusted Types default policy refuses all script
// text (public/tt-policy.js). Pages may render <script src> only; data blocks go into the HTML at build time.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { ROOT } from '../helpers';

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

it('no page or component renders a <script> without src', () => {
  const hits: string[] = [];
  for (const dir of ['app', 'components', 'tools']) {
    for (const f of walk(path.join(ROOT, dir)).filter(f => f.endsWith('.tsx'))) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/<script\b[^>]*>/g)) if (!/\bsrc=/.test(m[0])) hits.push(`${path.relative(ROOT, f)}: ${m[0]}`);
    }
  }
  expect(hits).toEqual([]);
});
