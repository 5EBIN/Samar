#!/usr/bin/env node
// Localkit migration: demo HTML -> Next.js inputs.
// Usage: node extract.mjs <path/to/tools-demo.html> <outDir>
// Produces:
//   manifest/tools.json        every tool: id, name, category, route, keywords, preview, engines (detected), guides
//   manifest/routes.json       demo hash id -> Next route (the mapper)
//   content/guides/*.mdx       guides (frontmatter + HTML body)
//   content/blog/*.mdx         blog posts
//   content/legal/*.mdx        privacy and terms
//   prompts/*.json             prompt templates
//   legacy/legacy-runtime.js   the demo's tool code, reusable inside Next (see legacy/README)
//   legacy/legacy.css          the demo's styles
//   legacy/assets.json         library ids -> self-hosted paths to fill (CSP: no CDN at runtime)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractCss, hardenRuntime, mapHashLinks, regexWorkerSource } from './lib/transform.mjs';

const [, , demoPath, outDir = 'out'] = process.argv;
if (!demoPath) { console.error('usage: node extract.mjs tools-demo.html outDir'); process.exit(1); }
const html = fs.readFileSync(demoPath, 'utf8');
const mk = d => fs.mkdirSync(path.join(outDir, d), { recursive: true });
['manifest', 'content/guides', 'content/blog', 'content/legal', 'prompts', 'legacy'].forEach(mk);
const write = (p, s) => fs.writeFileSync(path.join(outDir, p), typeof s === 'string' ? s : JSON.stringify(s, null, 2) + '\n');

// ---------- category + slug mapping (the mapper's fixed rules) ----------
const CAT_SLUG = { 'Featured': 'featured', 'PDF': 'pdf', 'Images': 'image', 'AI & prompts': 'ai', 'Career': 'career', 'Data': 'data', 'Research & surveys': 'research',
  'Developer': 'dev', 'Text': 'text', 'Files': 'files', 'Security & utility': 'utility', 'Design': 'design' };
const slugify = s => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- 1. read the live registry from the demo ----------
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route(/^https?:\/\/(?!localhost)/, r => r.abort()); // extraction never needs the network
await page.goto(pathToFileURL(path.resolve(demoPath)).href);
await page.waitForFunction(() => window.__LK, null, { timeout: 10000 });
const data = await page.evaluate(() => {
  const L = window.__LK;
  const libsUsed = fn => [...new Set([...String(fn).matchAll(/lib\('([a-z]+)'\)/g)].map(m => m[1]))];
  const helpersUsed = fn => { const s = String(fn); return ['pdfDoc', 'samplePdf', 'sampleImage', 'dropzone', 'save', 'copy', 'takeHand', 'RG.', 'UG.', 'PII', 'MODELS']
    .filter(h => s.includes(h)); };
  // guides render HTML through V.guide; collect raw fields instead
  return {
    cats: L.CATS, rank: L.RANK, libs: L.LIBS,
    tools: L.T.map(t => ({ id: t.id, category: t.c, name: t.n, description: t.d, keywords: t.kw, preview: !!t.pv, engines: libsUsed(t.run), helpers: helpersUsed(t.run) })),
    guides: L.G.map(g => ({ ...g })), posts: (L.B || []).map(b => ({ ...b })), legal: L.LEGAL.map(l => ({ ...l })), prompts: L.P.map(p => ({ ...p }))
  };
});
await browser.close();
if (errors.length) { console.error('demo threw while loading:', errors); process.exit(1); }

// ---------- 2. mapper: tools.json + routes.json ----------
const guideByTool = {};
data.guides.forEach(g => { if (g.tool) (guideByTool[g.tool] ||= []).push(g.slug); });
const ENGINE_NAMES = { pdflib: 'pdf-lib', pdfjs: 'pdfjs-dist', qr: 'qrcode-generator', marked: 'marked', purify: 'dompurify', fflate: 'fflate', htmlimg: 'html-to-image' };
const tools = data.tools.map(t => {
  const cat = CAT_SLUG[t.category] || slugify(t.category);
  return { ...t, categorySlug: cat, slug: slugify(t.name), route: `/${cat}/${slugify(t.name)}`, legacyId: t.id,
    engines: [...new Set([...t.engines, ...(t.helpers.includes('pdfDoc') ? ['pdfjs'] : []), ...(t.helpers.includes('samplePdf') ? ['pdflib'] : [])])].map(e => ENGINE_NAMES[e] || e), guides: guideByTool[t.id] || [], status: t.preview ? 'preview' : 'live' };
});
const dupe = tools.map(t => t.route).filter((r, i, a) => a.indexOf(r) !== i);
if (dupe.length) { console.error('duplicate routes:', dupe); process.exit(1); }
const routes = { home: '/', guides: '/guides', blog: '/blog' };
tools.forEach(t => routes[t.id] = t.route);
data.guides.forEach(g => routes['guide-' + g.slug] = '/guides/' + g.slug);
data.posts.forEach(b => routes['post-' + b.slug] = '/blog/' + b.slug);
data.legal.forEach(l => routes['legal-' + l.slug] = '/' + l.slug);
write('manifest/tools.json', { generatedFrom: path.basename(demoPath), categories: data.cats.map(c => ({ name: c, slug: CAT_SLUG[c] })), order: data.rank, tools });
write('manifest/routes.json', routes);

// ---------- 3. content ----------
const fm = o => '---\n' + Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n') + '\n---\n';
const body = g => [g.answer ? `<div class="answer"><b>Quick answer</b><p>${g.answer}</p></div>` : '',
  ...(g.secs || []).map(([h, b]) => `\n## ${h}\n\n${b}\n`), ...(g.faq || []).map(([q, a]) => `\n### ${q}\n\n${a}\n`)].map(x => mapHashLinks(x, routes)).join('\n');
data.guides.forEach(g => write(`content/guides/${g.slug}.mdx`, fm({ slug: g.slug, title: g.title, description: g.desc, type: g.type, pillar: g.pillar, tool: g.tool, updated: g.updated, mins: g.mins, related: g.related }) + body(g)));
data.posts.forEach(b => write(`content/blog/${b.slug}.mdx`, fm({ slug: b.slug, kind: 'blog', title: b.title, description: b.desc, type: b.type, pillar: b.pillar, tool: b.tool, updated: b.updated, mins: b.mins, related: b.related }) + body(b)));
data.legal.forEach(l => write(`content/legal/${l.slug}.mdx`, fm({ slug: l.slug, title: l.title, description: l.desc, version: l.ver, updated: l.updated }) + body(l)));
data.prompts.forEach(p => write(`prompts/${p.id}.json`, { id: p.id, title: p.t, category: p.c, role: p.r, models: p.m, tags: p.tags, variables: p.v, body: p.b, example_output: p.ex, loop: p.loop || null, source: 'original' }));

// ---------- 4. legacy runtime (reuse the already-written JS inside Next) ----------
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const cut = script.indexOf('/* ================= migration hook');
if (cut < 0) throw new Error('migration hook not found in demo');
const core = script.slice(script.indexOf('{') + 1, cut);
const runtime = `// GENERATED from ${path.basename(demoPath)} by extract.mjs. Do not edit; edit the demo or port the tool.
// Exposes window.LocalkitLegacy.mount(toolId, element, {navigate}) for the Next <LegacyTool> component.
(function(){
if (window.LocalkitLegacy) return;
${core}
let __nav = id => location.assign('/' + id);
const go = id => __nav(id);
function __ensureToast(){ if (!document.getElementById('toast')) { const t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role','status'); t.setAttribute('aria-live','polite'); document.body.appendChild(t); } }
window.LocalkitLegacy = {
  version: ${JSON.stringify(new Date().toISOString().slice(0, 10))},
  ids: T.map(t => t.id),
  mount(id, el, opts = {}) {
    const tool = T.find(t => t.id === id); if (!tool) throw new Error('Unknown legacy tool: ' + id);
    if (opts.navigate) __nav = opts.navigate;
    __ensureToast();
    const prev = document.getElementById('page'); if (prev && prev !== el) prev.removeAttribute('id');
    el.id = 'page'; el.classList.add('page');
    tool.run();
    return () => { el.innerHTML = ''; el.removeAttribute('id'); };
  },
  handoff(v) { HAND = v; }
};
Object.freeze(window.LocalkitLegacy);
Object.defineProperty(window, 'LocalkitLegacy', { value: window.LocalkitLegacy, writable: false, configurable: false });
if (window.__LK_ASSETS) Object.freeze(window.__LK_ASSETS);
})();
`;
write('legacy/legacy-runtime.js', hardenRuntime(runtime));
write('legacy/regex-worker.js', regexWorkerSource(runtime));
const css = extractCss(html);
write('legacy/legacy.css', '/* GENERATED from the demo by extract.mjs. The Next shell reuses the .shell/.rail/.top rules. */\n' + css);
const assets = Object.fromEntries(Object.entries(data.libs).map(([k, [p]]) => [k, `/vendor/${(ENGINE_NAMES[k] || k)}/${p.split('/').pop()}`]));
assets.pdfjsWorker = '/vendor/pdfjs-dist/pdf.worker.min.js';
write('legacy/assets.json', assets);

console.log(`tools ${tools.length} · guides ${data.guides.length} · posts ${data.posts.length} · legal ${data.legal.length} · prompts ${data.prompts.length}`);
console.log(`no guide: ${tools.filter(t => !t.guides.length).map(t => t.id).join(', ') || 'none'}`);
console.log(`engines detected: ${[...new Set(tools.flatMap(t => t.engines))].join(', ')}`);
