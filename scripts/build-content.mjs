#!/usr/bin/env node
// Validates every content file with strict schemas, renders and sanitises the bodies,
// and writes .generated/content.json for the pages. Fails the build on any invalid file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ManifestSchema, RoutesSchema, GuideFrontmatter, BlogFrontmatter, LegalFrontmatter, PromptSchema, promptProblems, parseStrict, splitFrontmatter } from '../lib/content/schema.ts';
import { renderBody } from '../lib/content/render.ts';

const root = path.resolve(import.meta.dirname, '..');
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const json = p => JSON.parse(rd(p));

const manifest = parseStrict(ManifestSchema, json('manifest/tools.json'), 'manifest/tools.json');
const routes = parseStrict(RoutesSchema, json('manifest/routes.json'), 'manifest/routes.json');
const toolIds = new Set(manifest.tools.map(t => t.id));
// Tools switched off (status "off") are not public: content may not count, link or point a "Do it now" card at them.
// A tool behind a feature flag is public while its flag is on, as in lib/registry.ts (FLAG_TOOLS in lib/flags.ts).
const flagsOn = new Set([...Object.entries(json('manifest/flags.json')).filter(([k, v]) => k !== 'note' && v === true).map(([k]) => k),
  ...(process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').map(x => x.trim()).filter(Boolean)]);
const FLAG_TOOLS = { sitemaker: 'sitemaker', slides: 'slides' };
const offTools = manifest.tools.filter(t => t.status === 'off' && !(FLAG_TOOLS[t.id] && flagsOn.has(FLAG_TOOLS[t.id])));
/** The public tool count, from the registry's rule. Content writes {{toolCount}} instead of a number. */
const toolCount = manifest.tools.length - offTools.length;

const load = (dir, schema) => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.mdx')).sort().map(f => {
  const where = `${dir}/${f}`;
  const raw = rd(where);
  // A catalogue-size statement must be {{toolCount}}; coverage facts ("26 tools have no guide yet") are allowed (tests/unit/content-counts.test.ts).
  if (/\b\d{2,3}\s+(?:free\s+)?(?:browser\s+)?tools\b(?!\s+(?:have|has|are|still|lack|need)\s+(?:no|not|yet|without|missing)\b|\s+(?:without|lacking|missing)\b)/i.test(raw)) throw new Error(`${where}: write the tool count as {{toolCount}} so it comes from the registry`);
  const { data, body } = splitFrontmatter(raw.replaceAll('{{toolCount}}', String(toolCount)), where);
  const fm = parseStrict(schema, { ...data }, where);
  if (fm.slug + '.mdx' !== f) throw new Error(`${where}: slug "${fm.slug}" does not match the file name`);
  return { ...fm, html: renderBody(body) };
});

const guides = load('content/guides', GuideFrontmatter);
const posts = load('content/blog', BlogFrontmatter);
const legal = load('content/legal', LegalFrontmatter);
for (const g of [...guides, ...posts]) {
  if (g.tool !== 'home' && !toolIds.has(g.tool)) throw new Error(`${g.slug}: unknown tool "${g.tool}"`);
  if (offTools.some(t => t.id === g.tool)) throw new Error(`${g.slug}: tool "${g.tool}" is switched off`);
}
for (const c of [...guides, ...posts, ...legal]) {
  const off = offTools.find(t => c.html.includes(`href="${t.route}"`));
  if (off) throw new Error(`${c.slug}: links to ${off.route}, which is switched off`);
}
const prompts = fs.readdirSync(path.join(root, 'prompts')).filter(f => f.endsWith('.json')).sort()
  .map(f => parseStrict(PromptSchema, json(`prompts/${f}`), `prompts/${f}`));
for (const p of prompts) { const bad = promptProblems(p); if (bad.length) throw new Error(`prompts/${p.id}.json: ${bad.join('; ')}`); }

fs.mkdirSync(path.join(root, '.generated'), { recursive: true });
fs.writeFileSync(path.join(root, '.generated/content.json'), JSON.stringify({ guides, posts, legal, prompts: prompts.length }, null, 1) + '\n');
console.log(`content: ${manifest.tools.length} tools (${toolCount} public) · ${guides.length} guides · ${posts.length} posts · ${legal.length} legal · ${prompts.length} prompts · ${Object.keys(routes).length} routes`);

// Licences page data: every runtime package, the self-hosted fonts and bundled data, read from node_modules at build.
const USES = {
  'next': 'Site framework', 'react': 'User interface', 'react-dom': 'User interface', 'next-intl': 'Text and translations',
  'zod': 'Checking tool manifests and inputs', 'comlink': 'Talking to background workers', 'serwist': 'Offline support',
  'pdf-lib': 'Editing PDFs', 'pdfjs-dist': 'Reading and rendering PDFs', 'qrcode-generator': 'QR codes', 'marked': 'Markdown',
  'dompurify': 'Cleaning HTML and SVG', 'fflate': 'ZIP files', 'html-to-image': 'Exporting previews as images',
  'tesseract.js': 'OCR: reading text from images and scans (loaded only when the OCR tool runs)',
  'prettier': 'Formatting the code in the Website maker\'s React and Vue "Source project" downloads (loaded only when one is asked for)',
  'vue': 'Vue runtime copied into the Website maker\'s Vue "Ready to deploy" downloads (read into the zip, never run by this site)',
  'lucide-static': 'Icons in pages made by the landing-page generator (a subset copied into engines/sitegen/icon-data.ts at build time)',
  '@fontsource/dm-sans': 'Font', '@fontsource/dm-serif-display': 'Font', '@fontsource/ibm-plex-mono': 'Font', '@fontsource/space-grotesk': 'Font',
};
const pkgJson = json('package.json');
// Packages that ship inside another package's vendored build (pdf-lib's bundle carries these).
const BUNDLED = { 'tesseract.js-core': 'tesseract.js', 'pako': 'pdf-lib', '@pdf-lib/standard-fonts': 'pdf-lib', '@pdf-lib/upng': 'pdf-lib', 'tslib': 'pdf-lib', 'scheduler': 'react-dom' };
const BUNDLED_USES = { 'tesseract.js-core': 'The Tesseract OCR engine compiled to WebAssembly, served beside tesseract.js', 'pako': 'Compression inside pdf-lib', '@pdf-lib/standard-fonts': 'Standard PDF font metrics inside pdf-lib', '@pdf-lib/upng': 'PNG decoding inside pdf-lib', 'tslib': 'TypeScript helpers inside pdf-lib', 'scheduler': 'Task scheduling inside React DOM (also in the React runtime copied into React "Ready to deploy" downloads)' };
const HEADER_NOTICE = { 'qrcode-generator': 'dist/qrcode.js' };
const pkgDir = name => path.join(root, 'node_modules', name);
const licenceText = name => {
  const dir = pkgDir(name);
  const f = fs.readdirSync(dir).find(x => /^(?:licen[cs]e|copying)(?:\.(?:md|txt))?$/i.test(x));
  let text;
  if (f) text = fs.readFileSync(path.join(dir, f), 'utf8').trim();
  else if (HEADER_NOTICE[name]) {
    // No licence file in the package: use the copyright and licence header of the file we ship.
    const lines = fs.readFileSync(path.join(dir, HEADER_NOTICE[name]), 'utf8').split('\n');
    const head = lines.slice(0, lines.findIndex(l => !l.startsWith('//'))).map(l => l.replace(/^\/\/ ?/, '')).join('\n').trim();
    if (!/copyright/i.test(head) || !/licen[cs]e/i.test(head)) throw new Error(`licences: ${name} header has no notice`);
    text = head;
  } else throw new Error(`licences: ${name} ships no licence file`);
  // pako is MIT AND Zlib: its LICENSE file holds the MIT text; the Zlib notice is the header of its zlib port.
  if (name === 'pako') {
    const src = fs.readFileSync(path.join(dir, 'lib/zlib/deflate.js'), 'utf8');
    const zlib = src.split('\n').slice(2).filter((l, i, a) => a.slice(0, i + 1).every(x => x.startsWith('//'))).map(l => l.replace(/^\/\/ ?/, '')).join('\n').trim();
    if (!/Altered source versions must be plainly marked/.test(zlib)) throw new Error('licences: pako Zlib notice not found');
    text += '\n\n--- Zlib licence (lib/zlib) ---\n\n' + zlib;
  }
  return text;
};
const row = (name, use, bundledIn) => {
  if (!bundledIn && !pkgJson.dependencies[name] && !pkgJson.devDependencies[name]) throw new Error(`licences: ${name} is not a dependency`);
  const p = JSON.parse(fs.readFileSync(path.join(pkgDir(name), 'package.json'), 'utf8'));
  const license = typeof p.license === 'string' ? p.license : p.license?.type;
  if (!license) throw new Error(`licences: ${name} has no licence field`);
  return { name, version: p.version, license, use, ...(bundledIn ? { bundledIn } : {}), text: licenceText(name) };
};
const licRows = [
  ...Object.keys(USES).map(name => row(name, USES[name])),
  ...Object.keys(BUNDLED).map(name => row(name, BUNDLED_USES[name], BUNDLED[name])),
];
const lock = json('models.lock.json');
if (lock['blink-8M'].license !== 'mit') throw new Error('licences: blink-8M licence changed in models.lock.json');
if (lock['blink-8M-lite'].license !== 'mit') throw new Error('licences: blink-8M-lite licence changed in models.lock.json');
licRows.push({ name: 'blink-8M embedding model (MinishLab), and blink-8M-lite (pruned, int8, made from it for this project)', version: lock['blink-8M'].revision.slice(0, 10), license: 'MIT', use: 'Meaning-based search in Search your files and the meaning check in the feedback analyser; the lite file reads pasted text in the Website maker (served from /models/v1, loaded only when turned on)', text: fs.readFileSync(path.join(root, 'models/blink-8M.LICENSE'), 'utf8').trim() });
if (lock.tesseract?.license !== 'apache-2.0') throw new Error('licences: Tesseract data licence changed in models.lock.json');
licRows.push({ name: 'Tesseract language data (eng, ara, hin, 4.0.0_best_int)', version: '4.0.0_best_int', license: 'Apache-2.0', use: 'OCR in English, Arabic and Hindi (served from /models/v1/tesseract, loaded only when OCR runs with that language)', text: fs.readFileSync(path.join(root, 'node_modules/tesseract.js-core/LICENSE'), 'utf8').trim() });
licRows.push({ name: 'VADER sentiment lexicon', version: 'see engines/vader/LICENSE', license: 'MIT', use: 'Sentiment scores for survey comments (engines/vader)', text: fs.readFileSync(path.join(root, 'engines/vader/LICENSE'), 'utf8').trim() });
// Code compiled into files we serve that has no npm package of its own with a licence file (tesseract.js-core's C
// libraries, onnxruntime-web, whose package ships no LICENSE). Texts are copied unchanged into licenses/third-party,
// pinned by sha256 in its index.json. A long text with an href is also served as a file and linked from /licenses.
{
  const dir = path.join(root, 'licenses/third-party');
  const idx = json('licenses/third-party/index.json');
  for (const c of idx.components) {
    const parts = c.files.map(f => {
      const buf = fs.readFileSync(path.join(dir, f));
      if (crypto.createHash('sha256').update(buf).digest('hex') !== idx.sha256[f]) throw new Error(`licences: ${f} does not match its sha256 in licenses/third-party/index.json`);
      return buf.toString('utf8').trim();
    });
    licRows.push({ name: c.name, version: c.version, license: c.license, use: c.use, ...(c.bundledIn ? { bundledIn: c.bundledIn } : {}),
      ...(c.href ? { href: c.href } : {}), text: `${parts.join('\n\n')}\n\nSource: ${c.source}${c.patches ? `\nChanges applied by the ${c.bundledIn} build, not by Samar:\n${c.patches.map(u => `- ${u}`).join('\n')}` : ''}` });
    if (c.href) {
      const out = path.join(root, 'public', c.href);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.copyFileSync(path.join(dir, c.files[0]), out);
    }
  }
}
// Every model file the site serves, with its sha256 and size: core/model-store.ts uses the size to download large files
// in parallel ranges and to show the size first; the settings and offline pages read it too.
{
  const models = {};
  const add = (dir, files) => { for (const [f, sha256] of Object.entries(files)) {
    const url = dir + f, disk = path.join(root, 'public', url);
    if (!fs.existsSync(disk)) throw new Error(`models: ${url} is in models.lock.json but not in public/`);
    models[url] = { sha256, size: fs.statSync(disk).size };
  } };
  add(lock['blink-8M'].path, lock['blink-8M'].files);
  add(lock['blink-8M-lite'].path, lock['blink-8M-lite'].files);
  add(lock.tesseract.path, lock.tesseract.files);
  add(lock.ppocr.path, lock.ppocr.files);
  fs.writeFileSync(path.join(root, '.generated/models.json'), JSON.stringify(models, null, 1) + '\n');
}
// NOTICE is generated from the same rows, so it can never drift from /licenses (a test checks it).
const noticeText = rows => ['Samar', 'Copyright 2026 Sebin Shaiju and the Samar authors. Licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only; see LICENSE).', 'Additional permission under AGPL-3.0 section 7: the pages, styles, code and files that the Website maker and the landing page generator generate for a user (their exports) are not covered by the AGPL. They are the user\'s, dedicated to the public domain under CC0 1.0 as each export\'s LICENSE.txt says; fonts, icons and libraries inside an export keep their own licences.', 'The names "Samar" and "Orchide" and their logos are not licensed under the AGPL or CC0.', '',
  'This product ships the following third-party components. This file is generated by scripts/build-content.mjs; do not edit it by hand.', '',
  ...rows.flatMap(r => [`== ${r.name} ${r.version} (${r.license})${r.bundledIn ? ` — bundled in ${r.bundledIn}` : ''}`, `Used for: ${r.use}`, '', r.text, ''])].join('\n');
fs.writeFileSync(path.join(root, 'NOTICE'), noticeText(licRows));
fs.writeFileSync(path.join(root, '.generated/licenses.json'), JSON.stringify(licRows, null, 1) + '\n');
