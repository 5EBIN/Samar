// The logo (Sebin, 2026-12-15): "Local" in the text colour (black by day), "kit" and the square in the accent. The
// brand sits inside a link, so without its own colour the whole word took the link blue.
import fs from 'node:fs';
import { expect, it } from 'vitest';

it('the brand sets its own text colour and keeps "kit" in the accent', () => {
  const css = fs.readFileSync('app/base.css', 'utf8');
  expect(css).toMatch(/\.brand\{[^}]*color:var\(--ink\)/);
  expect(css).toMatch(/\.brand b\{[^}]*color:var\(--g\)/);
  expect(css).toMatch(/\.mark\{[^}]*background:var\(--g\)/);
});
