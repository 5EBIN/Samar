#!/usr/bin/env node
// Re-applies the kit's text transforms to the committed extractor output, without a browser.
// The full extractor (kit/extract.mjs) needs Chromium; this covers the parts that are plain text.
import fs from 'node:fs';
import path from 'node:path';
import { extractCss, hardenRuntime, mapHashLinks, regexWorkerSource, TO_CSV_GUARDED } from '../kit/lib/transform.mjs';

const root = path.resolve(import.meta.dirname, '..');
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const wr = (p, s) => fs.writeFileSync(path.join(root, p), s);
const routes = JSON.parse(rd('manifest/routes.json'));

// Always start from the demo's own script, so every hardening step is re-applied exactly once.
const demo = rd('kit/demo/tools-demo.html');
const rt = rd('legacy/legacy-runtime.js');
wr('legacy/regex-worker.js', regexWorkerSource(rt));
if (!rt.includes("Engine not self-hosted")) wr('legacy/legacy-runtime.js', hardenRuntime(rt));
else if (rt.includes("URL.createObjectURL(new Blob([code],{type:'text/javascript'}))"))
  wr('legacy/legacy-runtime.js', rt.replace("new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})))", "new Worker('/legacy/regex-worker.js')"));
// Runtimes hardened before the CSV guard existed get it here (same replacement as hardenRuntime).
{
  const cur = rd('legacy/legacy-runtime.js');
  const old = `const toCSV=rows=>rows.map(r=>r.map(c=>/[",\\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join(',')).join('\\n');`;
  if (!cur.includes('const csvCell=') && cur.includes(old)) wr('legacy/legacy-runtime.js', cur.replace(old, TO_CSV_GUARDED));
}
wr('legacy/legacy.css', '/* GENERATED from the demo by extract.mjs. The Next shell reuses the .shell/.rail/.top rules. */\n' + extractCss(demo));
for (const dir of ['content/guides', 'content/blog', 'content/legal'])
  for (const f of fs.readdirSync(path.join(root, dir))) wr(`${dir}/${f}`, mapHashLinks(rd(`${dir}/${f}`), routes));
console.log('legacy runtime, css and content links regenerated');
