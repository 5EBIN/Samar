// The logo (Sebin, 2026-12-18, from his image): a samar tree in a cream circle on a gold square, and "samar" in lower
// case in the display font with a brown gradient (gold at night, where brown would not show). The brand sits inside a
// link, so it sets its own colour; without it the word would take the link blue.
import fs from 'node:fs';
import { expect, it } from 'vitest';

it('the brand sets its own gradient colours for day and night', () => {
  const css = fs.readFileSync('app/base.css', 'utf8');
  expect(css).toMatch(/\.brand\{[^}]*color:var\(--brand2\)[^}]*linear-gradient\(180deg,var\(--brand1\),var\(--brand2\)\)/);
  expect(css).toMatch(/:root\{[^}]*--brand1:#705335;--brand2:#331F0F/);
  expect(css).toMatch(/:root\[data-mode=night\]\{[^}]*--brand1:#F3DC8E;--brand2:#DFBF60/);
});

it('the header mark and the app icon draw the same samar tree', () => {
  const shell = fs.readFileSync('components/Shell.tsx', 'utf8'), icon = fs.readFileSync('public/icon.svg', 'utf8');
  const tree = /<path fill="#4A2E1A" d="([^"]+)"/;
  expect(shell.match(tree)?.[1]).toBeTruthy();
  expect(shell.match(tree)?.[1]).toBe(icon.match(tree)?.[1]);
  for (const s of [shell, icon]) expect(s).toMatch(/fill="#DFBF60"[\s\S]*fill="#FEF5DB"/);
  for (const f of ['components/Shell.tsx', 'components/Footer.tsx']) expect(fs.readFileSync(f, 'utf8')).toContain('<span className="brand">samar</span>');
});
