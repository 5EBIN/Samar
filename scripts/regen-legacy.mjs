#!/usr/bin/env node
// Re-applies the kit's text transforms to the committed extractor output, without a browser.
// The full extractor (kit/extract.mjs) needs Chromium; this covers the parts that are plain text.
import fs from 'node:fs';
import path from 'node:path';
import { extractCss, hardenRuntime, mapHashLinks } from '../kit/lib/transform.mjs';

const root = path.resolve(import.meta.dirname, '..');
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const wr = (p, s) => fs.writeFileSync(path.join(root, p), s);
const routes = JSON.parse(rd('manifest/routes.json'));

const rt = rd('legacy/legacy-runtime.js');
if (!rt.includes("Engine not self-hosted")) wr('legacy/legacy-runtime.js', hardenRuntime(rt));
wr('legacy/legacy.css', '/* GENERATED from the demo by extract.mjs. The Next shell reuses the .shell/.rail/.top rules. */\n' + extractCss(rd('kit/demo/tools-demo.html')));
for (const dir of ['content/guides', 'content/blog', 'content/legal'])
  for (const f of fs.readdirSync(path.join(root, dir))) wr(`${dir}/${f}`, mapHashLinks(rd(`${dir}/${f}`), routes));
console.log('legacy runtime, css and content links regenerated');
