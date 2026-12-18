// The logo (Sebin, 2026-12-18): the square stays in the accent; "Samar" in the text colour with its "S" in the accent
// (blue by day, green at night), set in the true italic of the display font. The brand sits inside a link, so without
// its own colour the word would take the link blue.
import fs from 'node:fs';
import { expect, it } from 'vitest';

it('the brand sets its own text colour, its italic initial and the square keep the accent', () => {
  const css = fs.readFileSync('app/base.css', 'utf8');
  expect(css).toMatch(/\.brand\{[^}]*color:var\(--ink\)/);
  expect(css).toMatch(/\.brand b\{[^}]*font-style:italic[^}]*color:var\(--g\)/);
  expect(css).toMatch(/\.mark\{[^}]*background:var\(--g\)/);
  expect(fs.readFileSync('app/globals.css', 'utf8')).toMatch(/@font-face\{font-family:'Samar Mark';font-style:italic[^}]*samar-mark-italic\.woff2/);
  expect(fs.statSync('app/fonts/samar-mark-italic.woff2').size).toBeLessThan(2048);
  for (const f of ['components/Shell.tsx', 'components/Footer.tsx']) expect(fs.readFileSync(f, 'utf8')).toContain('<span className="brand"><b>S</b>amar</span>');
});
