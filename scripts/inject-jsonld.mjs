#!/usr/bin/env node
// Writes JSON-LD into the built pages (lib/jsonld.mjs). Runs after `next build`, before the service worker is built,
// so the precache revisions cover the final HTML.   node scripts/inject-jsonld.mjs out
import fs from 'node:fs';
import path from 'node:path';
import { inject, plan } from '../lib/jsonld.mjs';
import { siteUrl as resolveSiteUrl } from '../lib/site-url.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] ?? 'out');
const siteUrl = resolveSiteUrl();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest/tools.json'), 'utf8'));
const content = JSON.parse(fs.readFileSync(path.join(root, '.generated/content.json'), 'utf8'));
const pages = plan(siteUrl, { tools: manifest.tools, guides: content.guides, posts: content.posts });
let n = 0;
for (const [route, data] of pages) {
  const file = path.join(out, route === '/' ? 'index.html' : `${route.slice(1)}.html`);
  if (!fs.existsSync(file)) continue; // a tool that is switched off has no page
  fs.writeFileSync(file, inject(fs.readFileSync(file, 'utf8'), data));
  n++;
}
console.log(`jsonld: ${n} pages`);
