// The app shell the service worker precaches (Sebin, 2026-12-11: keep the precache small): the home page, the offline
// page, the files those two pages load (global CSS and JS, inline-script files, root scripts) and the woff2 fonts their
// CSS uses. Everything else is cached at runtime on first use (sw/rules.ts).
import fs from 'node:fs';
import path from 'node:path';

export const SHELL_PAGES = ['index.html', 'offline.html'];
const ASSET = /(?:src|href)="(\/(?:_next\/static|_inline)\/[^"?#]+|\/[\w.-]+\.(?:js|svg|webmanifest))"/g;

export function shellFiles(out) {
  const files = new Set(SHELL_PAGES);
  for (const page of SHELL_PAGES) {
    const html = fs.readFileSync(path.join(out, page), 'utf8');
    for (const m of html.matchAll(ASSET)) {
      const rel = m[1].slice(1);
      if (rel === 'sw.js' || !fs.existsSync(path.join(out, rel))) continue;
      files.add(rel);
    }
  }
  for (const css of [...files].filter(f => f.endsWith('.css'))) {
    const text = fs.readFileSync(path.join(out, css), 'utf8');
    for (const m of text.matchAll(/url\(([^)'"]+\.woff2)\)/g)) {
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(css), m[1]));
      if (fs.existsSync(path.join(out, rel))) files.add(rel);
    }
  }
  return [...files].sort();
}
