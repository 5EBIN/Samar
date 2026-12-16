// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text. Nothing in this file looks at layouts; it only writes files.
//
// React and Vue export (round 12 part 2, from the proto/emitter prototype). Input is only our own page tree (vdom.ts)
// and its CSS: no parser, no design import. Four printers over one template:
//   - "Source project": a Vite project (JSX components, or Vue single-file components), text and links in
//     src/content.json with named fields, repeated parts as arrays rendered with map / v-for.
//   - "Ready to deploy": no build step. Our printer writes React.createElement / Vue h() calls directly, so no compiler
//     runs in the browser; the pinned React / Vue runtime is a file beside the pages, loaded as a classic script, so
//     the folder works from a static host and from a local folder.
// User text is never part of the code: it is data (content.json / content.js), and React and Vue print it as text.
// Pure: no DOM, no Node. The zip is the same bytes for the same input.
import { hostingReadme } from './hosting';
import { decodePic, zipFiles } from './pack';
import { mapTree, stripSlots } from './slots';
import { escAttr, escText, type Child, type VNode } from './vdom';

/** `head`: extra head markup the HTML export carries (canonical link, JSON-LD), already escaped; `notice`: the Lucide
 * comment the HTML export opens with when the page shows icons. */
export type EmitPage = { slug: string; title: string; description: string; css: string; tree: VNode; head?: string; notice?: string };
export type EmitFont = { family: string; style: string; weight: string; range: string; file: string; bytes: Uint8Array };
export type Framework = 'react' | 'vue';
export type EmitInput = {
  /** The site's name (package name, README). */ name: string;
  pages: EmitPage[]; fonts: EmitFont[];
  /** Pinned versions written into package.json and the README. */ versions: { react: string; vue: string; vite: string; pluginReact: string; pluginVue: string };
  /** Licence notices: the fonts' (OFL) and the icons' (ISC), written to NOTICE.txt. */ notices: string[];
  /** The output licence (CC0), written to LICENSE.txt. */ licence: string;
  /** The site's words as content.csv, for the update path in the README (edit, load, export, replace). */ csv: string;
};
export type Files = Record<string, string | Uint8Array>;

// ---- The template: the page tree with user content replaced by named fields ----

type Tpl = { k: 'el'; tag: string; attrs: [string, string | true][]; dyn: [string, string][]; kids: Tpl[] }
  | { k: 'text'; expr: string } | { k: 'lit'; text: string }
  | { k: 'loop'; expr: string; item: string; index: string; body: Tpl };
type Data = { [k: string]: string | Data[] | string[] | Data };

const flat = (c: Child[]): (VNode | string)[] => c.flatMap(x => x == null || x === false ? [] : Array.isArray(x) ? flat(x) : typeof x === 'object' ? [x] : [String(x)]);
const live = (v: unknown) => v != null && v !== false && v !== '';
const VOID = new Set(['br', 'hr', 'img', 'meta', 'input']);
/** Attributes whose value is the user's (moved to content.json); the rest are structure. */
const USER_ATTR: Record<string, string> = { href: 'href', src: 'image', alt: 'imageAlt', 'aria-label': 'ariaLabel', action: 'formAction' };
/** A field's name from the element that shows it. */
const TEXT_NAME: Record<string, string> = { h1: 'heading', h2: 'heading', h3: 'title', h4: 'title', h5: 'title', h6: 'title', a: 'link', button: 'button',
  b: 'label', strong: 'label', small: 'note', td: 'cell', th: 'header', label: 'label', summary: 'question', dt: 'term', dd: 'detail',
  figcaption: 'caption', blockquote: 'quote', q: 'quote', cite: 'name', time: 'time', option: 'option', em: 'emphasis', li: 'text' };

/** The structure of a node with user content blanked; runs of two or more same-shaped siblings count as one list. */
function shape(n: VNode | string): string {
  if (typeof n === 'string') return '#';
  const at = Object.entries(n.attrs).filter(([k, v]) => live(v) && k !== 'data-slot').map(([k, v]) => (USER_ATTR[k] ? `${k}=@` : `${k}=${v === true ? '' : String(v)}`)).join(' ');
  return `<${n.tag} ${at}>${runs(flat(n.children)).map(r => (r.n > 1 ? `[${r.shape}]` : r.shape)).join('')}</${n.tag}>`;
}
/** Consecutive element children of the same shape (text between them ends a run). */
function runs(kids: (VNode | string)[]): { start: number; n: number; shape: string }[] {
  const out: { start: number; n: number; shape: string }[] = [];
  kids.forEach((k, i) => {
    const s = shape(k), last = out.at(-1);
    if (last && typeof k !== 'string' && s === last.shape && last.shape !== '#') last.n++;
    else out.push({ start: i, n: 1, shape: s });
  });
  return out;
}

type Scope = { data: Data; expr: string; depth: number; used: Map<string, number> };
const nameIn = (sc: Scope, base: string) => {
  const n = (sc.used.get(base) ?? 0) + 1;
  sc.used.set(base, n);
  return n === 1 ? base : `${base}${n}`;
};
const listName = (n: VNode) => {
  const t = n.tag === 'li' ? 'item' : n.tag === 'tr' ? 'row' : n.tag === 'img' ? 'photo' : n.tag === 'a' ? 'link' : n.tag === 'details' ? 'question' : 'item';
  return t + 's';
};
const ident = (s: string) => /^[A-Za-z_$][\w$]*$/.test(s);
const member = (base: string, k: string) => (ident(k) ? `${base}.${k}` : `${base}[${JSON.stringify(k)}]`);

/** The template of a node, filling `sc.data` with its user content. */
function build(n: VNode, sc: Scope, collect: boolean): Tpl {
  const attrs: [string, string | true][] = [], dyn: [string, string][] = [];
  for (const [k, v] of Object.entries(n.attrs)) {
    if (!live(v) || k === 'data-slot') continue;
    if (USER_ATTR[k]) {
      const f = nameIn(sc, n.tag === 'a' && k === 'href' ? 'href' : USER_ATTR[k]!);
      if (collect) sc.data[f] = String(v);
      dyn.push([k, member(sc.expr, f)]);
    } else attrs.push([k, v === true ? true : String(v)]);
  }
  const kids = flat(n.children), out: Tpl[] = [];
  for (const r of runs(kids)) {
    const first = kids[r.start]!;
    if (r.n > 1 && typeof first !== 'string') {
      const key = nameIn(sc, listName(first)), item = sc.depth ? `item${sc.depth + 1}` : 'item', index = sc.depth ? `i${sc.depth + 1}` : 'i';
      const list: Data[] = [];
      let body: Tpl | null = null;
      for (let j = 0; j < r.n; j++) {
        const inner: Scope = { data: {}, expr: item, depth: sc.depth + 1, used: new Map() };
        const t = build(kids[r.start + j] as VNode, inner, true);
        if (!body) body = t;
        list.push(inner.data);
      }
      // A list of one-field items is a list of strings.
      const one = list.every(d => Object.keys(d).length === 1 && typeof Object.values(d)[0] === 'string') && Object.keys(list[0]!)[0];
      if (one) {
        const f = one;
        body = rewrite(body!, member(item, f), item);
        if (collect) sc.data[key] = list.map(d => d[f] as string);
      } else if (collect) sc.data[key] = list;
      out.push({ k: 'loop', expr: member(sc.expr, key), item, index, body: body! });
      continue;
    }
    for (let j = 0; j < r.n; j++) {
      const k = kids[r.start + j]!;
      if (typeof k === 'string') {
        if (!k.trim()) { out.push({ k: 'lit', text: k }); continue; }
        const f = nameIn(sc, TEXT_NAME[n.tag] ?? 'text');
        if (collect) sc.data[f] = k;
        out.push({ k: 'text', expr: member(sc.expr, f) });
      } else out.push(build(k, sc, collect));
    }
  }
  return { k: 'el', tag: n.tag, attrs, dyn, kids: out };
}
/** In a list of strings, the one field becomes the item itself. */
function rewrite(t: Tpl, from: string, to: string): Tpl {
  if (t.k === 'text') return t.expr === from ? { k: 'text', expr: to } : t;
  if (t.k === 'el') return { ...t, dyn: t.dyn.map(([a, e]) => [a, e === from ? to : e]), kids: t.kids.map(x => rewrite(x, from, to)) };
  if (t.k === 'loop') return { ...t, body: rewrite(t.body, from, to) };
  return t;
}

// ---- Parts: one component per top-level part of a page ----

const pascal = (s: string) => s.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, __, c: string) => c.toUpperCase()).replace(/^[^A-Za-z]+/, '');
function partName(n: VNode, i: number): string {
  if (n.tag === 'nav' || (n.tag === 'header' && i === 0)) return 'Nav';
  if (n.tag === 'footer') return 'Footer';
  for (const k of ['data-sec', 'id'] as const) { const v = n.attrs[k]; if (typeof v === 'string' && pascal(v)) return pascal(v); }
  if (String(n.attrs.class ?? '').split(/\s+/).includes('cta')) return 'CallToAction';
  if (i === 1 || n.tag === 'header') return 'Hero';
  return pascal(String(n.attrs.class ?? '').split(/\s+/)[0] || n.tag) || `Part${i + 1}`;
}
type Part = { name: string; comp: string; tpl: Tpl; data: Data; shape: string };
type PagePlan = { slug: string; comp: string; root: { tag: string; attrs: [string, string | true][] }; parts: Part[]; page: EmitPage };

/** Pictures inside pages become files under images/ (named by their box where they have one). */
function pictures(pages: EmitPage[]): { pages: EmitPage[]; files: [string, Uint8Array][] } {
  const seen = new Map<string, string>(), files: [string, Uint8Array][] = [], names = new Set<string>();
  let n = 0;
  const out = pages.map(pg => ({ ...pg, tree: mapTree(pg.tree, v => {
    const src = v.tag === 'img' && typeof v.attrs.src === 'string' ? v.attrs.src : null;
    if (!src) return v;
    let name = seen.get(src);
    if (!name) {
      const d = decodePic(src);
      if (!d) return v;
      const slot = typeof v.attrs['data-slot'] === 'string' ? v.attrs['data-slot'] : null;
      let base = slot ?? `img-${++n}`;
      while (names.has(`${base}.${d.ext}`)) base = `img-${++n}`;
      name = `images/${base}.${d.ext}`;
      names.add(`${base}.${d.ext}`); seen.set(src, name); files.push([name, d.bytes]);
    }
    return { ...v, attrs: { ...v.attrs, src: name } };
  }) as VNode }));
  return { pages: out, files };
}

function plan(pages: EmitPage[]): PagePlan[] {
  const shared = new Map<string, string>(); // component name -> shape of its first use
  const comps = new Map<string, number>();
  return pages.map(pg => {
    const tree = stripSlots(pg.tree) as VNode, used = new Map<string, number>();
    const parts = flat(tree.children).filter((x): x is VNode => typeof x === 'object').map((n, i) => {
      let name = partName(n, i);
      const k = (used.get(name) ?? 0) + 1; used.set(name, k); if (k > 1) name += k;
      const sc: Scope = { data: {}, expr: 'c', depth: 0, used: new Map() };
      const tpl = build(n, sc, true), s = shape(n);
      // The same part with the same structure on several pages is one component, fed each page's content.
      let comp = name;
      if (shared.has(name) && shared.get(name) !== s) {
        let j = (comps.get(name) ?? 1) + 1, c2 = `${name}${pascal(pg.slug)}`;
        while (shared.has(c2) && shared.get(c2) !== s) c2 = `${name}${pascal(pg.slug)}${j++}`;
        comps.set(name, j); comp = c2;
      }
      if (!shared.has(comp)) shared.set(comp, s);
      return { name, comp, tpl, data: sc.data, shape: s };
    });
    const rootAttrs = Object.entries(tree.attrs).filter(([k, v]) => live(v) && k !== 'data-slot').map(([k, v]) => [k, v === true ? true : String(v)] as [string, string | true]);
    return { slug: pg.slug, comp: pascal(pg.slug === 'index' ? 'home' : pg.slug) + 'Page', root: { tag: tree.tag, attrs: rootAttrs }, parts, page: pg };
  });
}
/** Components by name, each with its template (the first page that uses it). */
const components = (plans: PagePlan[]) => {
  const m = new Map<string, Tpl>();
  for (const p of plans) for (const x of p.parts) if (!m.has(x.comp)) m.set(x.comp, x.tpl);
  return m;
};
const contentOf = (plans: PagePlan[]) => Object.fromEntries(plans.map(p => [p.slug, Object.fromEntries(p.parts.map(x => [x.name, x.data]))]));

// ---- Printers ----

const JSX_ATTR: Record<string, string> = { class: 'className', for: 'htmlFor', colspan: 'colSpan', tabindex: 'tabIndex', autocomplete: 'autoComplete', enctype: 'encType' };
const SAFE = /^[\w .:#%,/()+=-]*$/;
const jsxAttr = (k: string, v: string | true) => { const n = JSX_ATTR[k] ?? k; return v === true ? n : SAFE.test(v) ? `${n}="${v}"` : `${n}={${JSON.stringify(v)}}`; };

/** JSX (source project). Text is an expression, so React prints it as text. */
function jsx(t: Tpl, key?: string): string {
  if (t.k === 'text') return `{${t.expr}}`;
  if (t.k === 'lit') return `{${JSON.stringify(t.text)}}`;
  if (t.k === 'loop') return `{${t.expr}.map((${t.item}, ${t.index}) => (${jsx(t.body, t.index)}))}`;
  const at = [...(key ? [`key={${key}}`] : []), ...t.attrs.map(([k, v]) => jsxAttr(k, v)), ...t.dyn.map(([k, e]) => `${JSX_ATTR[k] ?? k}={${e}}`)].join(' ');
  const open = `<${t.tag}${at ? ' ' + at : ''}`;
  if (VOID.has(t.tag) || !t.kids.length) return `${open} />`;
  return `${open}>${t.kids.map(k => jsx(k)).join('')}</${t.tag}>`;
}
/** React.createElement calls (ready to deploy). */
function rce(t: Tpl, key?: string): string {
  if (t.k === 'text') return t.expr;
  if (t.k === 'lit') return JSON.stringify(t.text);
  if (t.k === 'loop') return `${t.expr}.map(function (${t.item}, ${t.index}) { return ${rce(t.body, t.index)}; })`;
  const props = [...(key ? [`key: ${key}`] : []), ...t.attrs.map(([k, v]) => `${JSON.stringify(JSX_ATTR[k] ?? k)}: ${v === true ? 'true' : JSON.stringify(v)}`),
    ...t.dyn.map(([k, e]) => `${JSON.stringify(JSX_ATTR[k] ?? k)}: ${e}`)];
  return `h(${JSON.stringify(t.tag)}, ${props.length ? `{ ${props.join(', ')} }` : 'null'}${t.kids.map(k => ', ' + rce(k)).join('')})`;
}
/** Vue template (source project). {{ }} prints data as text; :attr binds data to an attribute. */
function vueTpl(t: Tpl, key?: string): string {
  if (t.k === 'text') return `{{ ${t.expr} }}`;
  // Whitespace between elements stays an expression, so neither Prettier nor Vue's whitespace handling can change it.
  if (t.k === 'lit') return `{{ ${JSON.stringify(t.text)} }}`;
  if (t.k === 'loop') { const b = vueTpl(t.body, t.index); return b.replace(/^<([a-z0-9]+)/, `<$1 v-for="(${t.item}, ${t.index}) in ${t.expr}"`); }
  const at = [...(key ? [`:key="${key}"`] : []), ...t.attrs.map(([k, v]) => (v === true ? k : `${k}="${escAttr(v)}"`)), ...t.dyn.map(([k, e]) => `:${k}="${e}"`)].join(' ');
  const open = `<${t.tag}${at ? ' ' + at : ''}`;
  if (VOID.has(t.tag)) return `${open} />`;
  return `${open}>${t.kids.map(k => vueTpl(k)).join('')}</${t.tag}>`;
}
/** Vue h() calls (ready to deploy). */
function vh(t: Tpl, key?: string): string {
  if (t.k === 'text') return t.expr;
  if (t.k === 'lit') return JSON.stringify(t.text);
  if (t.k === 'loop') return `${t.expr}.map(function (${t.item}, ${t.index}) { return ${vh(t.body, t.index)}; })`;
  const props = [...(key ? [`key: ${key}`] : []), ...t.attrs.map(([k, v]) => `${JSON.stringify(k)}: ${v === true ? '""' : JSON.stringify(v)}`),
    ...t.dyn.map(([k, e]) => `${JSON.stringify(k)}: ${e}`)];
  const kids = t.kids.map(k => vh(k));
  // A loop's items are spread into the children array, so every child stays a vnode or a string.
  const arr = t.kids.some(k => k.k === 'loop') ? `[].concat(${kids.join(', ')})` : `[${kids.join(', ')}]`;
  return `h(${JSON.stringify(t.tag)}, ${props.length ? `{ ${props.join(', ')} }` : 'null'}${kids.length ? ', ' + arr : ''})`;
}

// ---- Project files ----

const fontCss = (fonts: EmitFont[], dir: string) => fonts.map(f => {
  const q = (s: string) => s.replace(/[^\w .,+-]/g, '');
  return `@font-face{font-family:'${q(f.family)}';font-style:${q(f.style) || 'normal'};font-weight:${q(f.weight) || '400'};font-display:swap;` +
    (f.range ? `unicode-range:${f.range.replace(/[^\w+,\s?-]/g, '')};` : '') + `src:url(${dir}${f.file}) format('woff2')}`;
}).join('\n');
const head = (p: EmitPage) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escText(p.title)}</title><meta name="description" content="${escAttr(p.description)}">${p.head ?? ''}`;
/** The element React or Vue draws into adds no box, so the page lays out exactly as the HTML export does. */
const ROOT_CSS = '#root{display:contents}';
const doctype = (p: EmitPage) => `<!doctype html>\n${p.notice ?? ''}`;
const pkgName = (s: string) => (s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'my-site');
const enc = new TextEncoder();

/** Shared by both downloads: pictures, fonts, notices, licence. */
function commonFiles(x: EmitInput, pics: [string, Uint8Array][], at: string): Files {
  const f: Files = {};
  for (const [n, b] of pics) f[at + n] = b;
  for (const ft of x.fonts) f[at + 'fonts/' + ft.file] = ft.bytes;
  f['LICENSE.txt'] = x.licence;
  f['content.csv'] = x.csv;
  f['NOTICE.txt'] = 'Third-party material in this project\n\n' + x.notices.join('\n\n' + '-'.repeat(60) + '\n\n') + '\n';
  return f;
}

/** "Source project": a Vite project. `format` formats a file (Prettier in the browser); identity when absent. */
export async function sourceProject(fw: Framework, x: EmitInput, format: (code: string, file: string) => Promise<string> = async c => c): Promise<Files> {
  const { pages, files: pics } = pictures(x.pages), plans = plan(pages), comps = components(plans);
  const f: Files = commonFiles(x, pics, 'public/');
  const v = x.versions, ext = fw === 'react' ? 'jsx' : 'vue';
  for (const [name, tpl] of comps) {
    f[`src/components/${name}.${ext}`] = fw === 'react'
      ? `export default function ${name}({ c }) {\n  return ${jsx(tpl)};\n}\n`
      : `<script setup>\ndefineProps({ c: { type: Object, required: true } });\n</script>\n\n<template>\n${vueTpl(tpl)}\n</template>\n`;
  }
  f['src/content.json'] = JSON.stringify(contentOf(plans), null, 2) + '\n';
  f['src/fonts.css'] = fontCss(x.fonts, '/fonts/') + '\n';
  for (const p of plans) {
    f[`src/pages/${p.slug}.css`] = `body{margin:0}${ROOT_CSS}\n${p.page.css}\n`;
    const imports = [...new Set(p.parts.map(q => q.comp))].map(c => fw === 'react' ? `import ${c} from '../components/${c}.jsx';` : `import ${c} from '../components/${c}.vue';`).join('\n');
    const rootAt = p.root.attrs;
    if (fw === 'react') {
      f[`src/pages/${p.slug}.jsx`] = `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\n${imports}\nimport content from '../content.json';\nimport '../fonts.css';\nimport './${p.slug}.css';\n\nconst c = content[${JSON.stringify(p.slug)}];\n\nfunction ${p.comp}() {\n  return <${p.root.tag}${rootAt.length ? ' ' + rootAt.map(([k, val]) => jsxAttr(k, val)).join(' ') : ''}>${p.parts.map(q => `<${q.comp} c={${member('c', q.name)}} />`).join('')}</${p.root.tag}>;\n}\n\ncreateRoot(document.getElementById('root')).render(<StrictMode><${p.comp} /></StrictMode>);\n`;
    } else {
      f[`src/pages/${p.slug}.vue`] = `<script setup>\n${imports}\nimport content from '../content.json';\n\nconst c = content[${JSON.stringify(p.slug)}];\n</script>\n\n<template>\n<${p.root.tag}${rootAt.length ? ' ' + rootAt.map(([k, val]) => (val === true ? k : `${k}="${escAttr(val)}"`)).join(' ') : ''}>${p.parts.map(q => `<${q.comp} :c="${member('c', q.name)}" />`).join('')}</${p.root.tag}>\n</template>\n`;
      f[`src/pages/${p.slug}.js`] = `import { createApp } from 'vue';\nimport ${p.comp} from './${p.slug}.vue';\nimport '../fonts.css';\nimport './${p.slug}.css';\n\ncreateApp(${p.comp}).mount('#root');\n`;
    }
    f[`${p.slug}.html`] = `${doctype(p.page)}<html lang="en">\n<head>${head(p.page)}</head>\n<body><div id="root"></div><script type="module" src="/src/pages/${p.slug}.${fw === 'react' ? 'jsx' : 'js'}"></script></body>\n</html>\n`;
  }
  const deps = fw === 'react' ? { react: v.react, 'react-dom': v.react } : { vue: v.vue };
  const dev = fw === 'react' ? { '@vitejs/plugin-react': v.pluginReact, vite: v.vite } : { '@vitejs/plugin-vue': v.pluginVue, vite: v.vite };
  f['package.json'] = JSON.stringify({ name: pkgName(x.name), private: true, version: '1.0.0', type: 'module', license: 'CC0-1.0',
    scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, dependencies: deps, devDependencies: dev }, null, 2) + '\n';
  const inputs = plans.map(p => `      ${JSON.stringify(p.slug)}: resolve(root, ${JSON.stringify(p.slug + '.html')}),`).join('\n');
  f['vite.config.js'] = `import { resolve } from 'node:path';\nimport { defineConfig } from 'vite';\nimport ${fw} from '@vitejs/plugin-${fw}';\n\nconst root = import.meta.dirname;\n\nexport default defineConfig({\n  plugins: [${fw}()],\n  // Relative addresses, so the built site works in any folder of any host.\n  base: './',\n  build: {\n    rollupOptions: {\n      input: {\n${inputs}\n      },\n    },\n  },\n});\n`;
  f['.gitignore'] = 'node_modules\ndist\n';
  f['README.md'] = readme(fw, x, plans, 'source');
  for (const [k, val] of Object.entries(f)) if (typeof val === 'string' && /\.(jsx|js|vue|json)$/.test(k) && !k.startsWith('public/')) f[k] = await format(val, k);
  return f;
}

/** "Ready to deploy": the built site with no build step. */
export function readyToDeploy(fw: Framework, x: EmitInput, runtime: { file: string; bytes: Uint8Array; licence: string }): Files {
  const { pages, files: pics } = pictures(x.pages), plans = plan(pages), comps = components(plans);
  const f: Files = commonFiles(x, pics, '');
  const print = fw === 'react' ? rce : vh;
  const prelude = fw === 'react' ? 'var h = React.createElement;' : 'var h = Vue.h;';
  const defs = [...comps].map(([name, tpl]) => `  function ${name}(props) {\n    var c = props.c;\n    return ${print(tpl)};\n  }`).join('\n');
  const pagesJs = plans.map(p => `    ${JSON.stringify(p.slug)}: function (c) {\n      return h(${JSON.stringify(p.root.tag)}, { ${p.root.attrs.map(([k, v]) => `${JSON.stringify(fw === 'react' ? JSX_ATTR[k] ?? k : k)}: ${v === true ? (fw === 'react' ? 'true' : '""') : JSON.stringify(v)}`).join(', ')} }, ${p.parts.map(q => `h(${q.comp}, { c: ${member('c', q.name)} })`).join(', ')});\n    },`).join('\n');
  const mount = fw === 'react'
    ? `  ReactDOMClient.createRoot(el).render(page(content[name]));`
    : `  Vue.createApp({ render: function () { return page(content[name]); } }).mount(el);`;
  f['app.js'] = `// Generated by Localkit (CC0 1.0). Components as ${fw === 'react' ? 'React.createElement' : 'Vue h()'} calls: no build step, no compiler.\n// Your text and links are in content.js.\n(function () {\n  'use strict';\n  ${prelude}\n${defs}\n  var pages = {\n${pagesJs}\n  };\n  var el = document.getElementById('root');\n  var name = el.getAttribute('data-page');\n  var page = pages[name];\n  var content = window.LOCALKIT_CONTENT;\n${mount}\n})();\n`;
  f['content.js'] = `// Your site's text and links. Edit the words between quotes, then reload the page.\nwindow.LOCALKIT_CONTENT = ${JSON.stringify(contentOf(plans), null, 2)};\n`;
  f[`vendor/${runtime.file}`] = runtime.bytes;
  f[`vendor/${runtime.file.replace(/\.js$/, '')}.LICENSE.txt`] = runtime.licence;
  for (const p of plans) {
    f[`styles/${p.slug}.css`] = `body{margin:0}${ROOT_CSS}\n${fontCss(x.fonts, '../fonts/')}\n${p.page.css}\n`;
    f[`${p.slug}.html`] = `${doctype(p.page)}<html lang="en">\n<head>${head(p.page)}<link rel="stylesheet" href="styles/${p.slug}.css"></head>\n<body><div id="root" data-page="${escAttr(p.slug)}"></div><script src="vendor/${runtime.file}"></script><script src="content.js"></script><script src="app.js"></script></body>\n</html>\n`;
  }
  f['README.md'] = readme(fw, x, plans, 'ready');
  return f;
}

function readme(fw: Framework, x: EmitInput, plans: PagePlan[], kind: 'source' | 'ready'): string {
  const F = fw === 'react' ? 'React' : 'Vue', v = fw === 'react' ? x.versions.react : x.versions.vue;
  const pageList = plans.map(p => `- \`${p.slug}.html\``).join('\n');
  const body = kind === 'source'
    ? `# ${x.name}: ${F} source project\n\nMade with Localkit's Website maker tools. A [Vite](https://vite.dev) project using ${F} ${v}.\n\n## Run it on your computer\n\nYou need [Node.js](https://nodejs.org) 20 or newer.\n\n\`\`\`\nnpm install\nnpm run dev\n\`\`\`\n\nThen open the address it prints (usually http://localhost:5173).\n\n## Change the words\n\nYour text and links are in \`src/content.json\`, one block per page and per part of the page. Lists (products, features,\nquestions) are arrays. Edit the words between the quotes and save; the page in \`npm run dev\` updates by itself.\nThe layout is in \`src/components/\`, the styles in \`src/pages/*.css\`, the pictures in \`public/images/\`.\n\n## Build it\n\n\`\`\`\nnpm run build\n\`\`\`\n\nThis writes the finished site to \`dist/\`. Upload the contents of \`dist/\` to any host (see below). Pages:\n\n${pageList}\n`
    : `# ${x.name}: ${F}, ready to deploy\n\nMade with Localkit's Website maker tools. This folder is the finished site: no install and no build step.\nIt uses ${F} ${v} (in \`vendor/\`). Open \`index.html\` in a browser to see it, or upload the whole folder to a host.\n\n## Change the words\n\nYour text and links are in \`content.js\`. Edit the words between the quotes, save, and reload the page.\nPictures are in \`images/\`, styles in \`styles/\`.\n\nPages:\n\n${pageList}\n`;
  return `${body}\n${hostingReadme(kind === 'source' ? 'the `dist` folder' : 'this folder (the one with `index.html`)', kind === 'source' ? 'npm install && npm run build' : null)}\n## Licence\n\nThe code and styles Localkit generated are CC0 1.0 (see \`LICENSE.txt\`). Fonts, icons and ${F} keep their own\nlicences (see \`NOTICE.txt\`${kind === 'ready' ? ' and `vendor/`' : ''}). Your own words and pictures stay yours.\n`;
}

/** The project as one zip (fixed entry dates and order: the same input gives the same bytes). */
export const zipProject = (f: Files): Uint8Array => zipFiles(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? enc.encode(v) : v]));
