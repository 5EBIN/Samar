#!/usr/bin/env node
// Validates every content file with strict schemas, renders and sanitises the bodies,
// and writes .generated/content.json for the pages. Fails the build on any invalid file.
import fs from 'node:fs';
import path from 'node:path';
import { ManifestSchema, RoutesSchema, GuideFrontmatter, BlogFrontmatter, LegalFrontmatter, PromptSchema, parseStrict, splitFrontmatter } from '../lib/content/schema.ts';
import { renderBody } from '../lib/content/render.ts';

const root = path.resolve(import.meta.dirname, '..');
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const json = p => JSON.parse(rd(p));

const manifest = parseStrict(ManifestSchema, json('manifest/tools.json'), 'manifest/tools.json');
const routes = parseStrict(RoutesSchema, json('manifest/routes.json'), 'manifest/routes.json');
const toolIds = new Set(manifest.tools.map(t => t.id));

const load = (dir, schema) => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.mdx')).sort().map(f => {
  const where = `${dir}/${f}`;
  const { data, body } = splitFrontmatter(rd(where), where);
  const fm = parseStrict(schema, { ...data }, where);
  if (fm.slug + '.mdx' !== f) throw new Error(`${where}: slug "${fm.slug}" does not match the file name`);
  return { ...fm, html: renderBody(body) };
});

const guides = load('content/guides', GuideFrontmatter);
const posts = load('content/blog', BlogFrontmatter);
const legal = load('content/legal', LegalFrontmatter);
for (const g of [...guides, ...posts]) {
  if (g.tool !== 'home' && !toolIds.has(g.tool)) throw new Error(`${g.slug}: unknown tool "${g.tool}"`);
}
const prompts = fs.readdirSync(path.join(root, 'prompts')).filter(f => f.endsWith('.json')).sort()
  .map(f => parseStrict(PromptSchema, json(`prompts/${f}`), `prompts/${f}`));

fs.mkdirSync(path.join(root, '.generated'), { recursive: true });
fs.writeFileSync(path.join(root, '.generated/content.json'), JSON.stringify({ guides, posts, legal, prompts: prompts.length }, null, 1) + '\n');
console.log(`content: ${manifest.tools.length} tools · ${guides.length} guides · ${posts.length} posts · ${legal.length} legal · ${prompts.length} prompts · ${Object.keys(routes).length} routes`);

// Licences page data: every runtime package, the self-hosted fonts and bundled data, read from node_modules at build.
const USES = {
  'next': 'Site framework', 'react': 'User interface', 'react-dom': 'User interface', 'next-intl': 'Text and translations',
  'zod': 'Checking tool manifests and inputs', 'comlink': 'Talking to background workers', 'serwist': 'Offline support',
  'pdf-lib': 'Editing PDFs', 'pdfjs-dist': 'Reading and rendering PDFs', 'qrcode-generator': 'QR codes', 'marked': 'Markdown',
  'dompurify': 'Cleaning HTML and SVG', 'fflate': 'ZIP files', 'html-to-image': 'Exporting previews as images',
  '@fontsource/dm-sans': 'Font', '@fontsource/dm-serif-display': 'Font', '@fontsource/ibm-plex-mono': 'Font', '@fontsource/space-grotesk': 'Font',
};
const pkgJson = json('package.json');
const licRows = Object.keys(USES).map(name => {
  if (!pkgJson.dependencies[name] && !pkgJson.devDependencies[name]) throw new Error(`licences: ${name} is not a dependency`);
  const p = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8'));
  const license = typeof p.license === 'string' ? p.license : p.license?.type;
  if (!license) throw new Error(`licences: ${name} has no licence field`);
  return { name, version: p.version, license, use: USES[name] };
});
licRows.push({ name: 'VADER sentiment lexicon', version: 'see engines/vader/LICENSE', license: 'MIT', use: 'Sentiment scores for survey comments (engines/vader)' });
fs.writeFileSync(path.join(root, '.generated/licenses.json'), JSON.stringify(licRows, null, 1) + '\n');
