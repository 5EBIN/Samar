// The logo (Sebin, 2026-12-18): the square stays in the accent; the word "Samar" is one word in italic, amber honey by
// day and pale yellow blossom at night. The brand sits inside a link, so without its own colour the word would take the
// link blue.
import fs from 'node:fs';
import { expect, it } from 'vitest';

it('the brand sets its own honey colour in italic, and the square keeps the accent', () => {
  const css = fs.readFileSync('app/base.css', 'utf8');
  expect(css).toMatch(/\.brand\{[^}]*font-style:italic[^}]*color:var\(--brand\)/);
  expect(css).toMatch(/:root\{[^}]*--brand:#B45309/);
  expect(css).toMatch(/:root\[data-mode=night\]\{[^}]*--brand:#F2D27C/);
  expect(css).toMatch(/\.mark\{[^}]*background:var\(--g\)/);
  for (const f of ['components/Shell.tsx', 'components/Footer.tsx']) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/Local<b>kit/);
});
