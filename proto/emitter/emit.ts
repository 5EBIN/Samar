// PROTOTYPE (not wired into the app): emit a generated page as a React or Vue project.
// Input: the page's own element tree (vdom.ts) and CSS. Output: one component per top-level part (nav, hero, each
// section, cta, footer), all user text and links in content.json, and the page CSS unchanged.
// "Lite" hash-consing: components whose structure (tags, attributes, text slots) hashes the same are emitted once.
import { createHash } from 'node:crypto';
import type { Child, VNode } from '@/tools/uigen/vdom';

const flat = (c: Child[]): (VNode | string)[] => c.flatMap(x => x == null || x === false ? [] : Array.isArray(x) ? flat(x) : typeof x === 'object' ? [x] : [String(x)]);
const live = (v: unknown) => v != null && v !== false && v !== '';
const VOID = new Set(['br', 'hr', 'img', 'meta', 'input']);
/** Attributes whose value is user content (moved to content.json); the rest are structure. */
const USER_ATTR = new Set(['href', 'src', 'alt', 'aria-label']);
const JSX_NAME: Record<string, string> = { class: 'className', colspan: 'colSpan' };

export type Slot = { kind: 'text' | 'attr'; value: string };
export type Part = { name: string; tree: VNode; slots: Slot[]; shape: string };

/** Walks a part, replacing user text and user attributes with numbered slots; returns the slots and a shape string
 * (the tree with slots blanked) used for hashing. */
function slotsOf(n: VNode): { slots: Slot[]; shape: string } {
  const slots: Slot[] = [];
  const walk = (x: VNode | string): string => {
    if (typeof x === 'string') { slots.push({ kind: 'text', value: x }); return '#'; }
    const at = Object.entries(x.attrs).filter(([, v]) => live(v)).map(([k, v]) => {
      if (USER_ATTR.has(k)) { slots.push({ kind: 'attr', value: String(v) }); return `${k}=@`; }
      return `${k}=${v === true ? '' : String(v)}`;
    }).join(' ');
    return `<${x.tag} ${at}>${flat(x.children).map(walk).join('')}</${x.tag}>`;
  };
  return { slots, shape: walk(n) };
}

const pascal = (s: string) => s.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, __, c: string) => c.toUpperCase());
function nameOf(n: VNode, i: number): string {
  const id = typeof n.attrs.id === 'string' ? n.attrs.id : null;
  if (n.tag === 'nav' || n.tag === 'header' && i === 0) return 'Nav';
  if (n.tag === 'footer') return 'Footer';
  if (id) return pascal(id);
  const cls = String(n.attrs.class ?? '').split(/\s+/)[0];
  return pascal(cls || n.tag) || `Part${i}`;
}

export function splitParts(root: VNode): Part[] {
  const used = new Map<string, number>();
  return flat(root.children).filter((x): x is VNode => typeof x === 'object').map((n, i) => {
    let name = nameOf(n, i);
    if (i === 1 && !n.attrs.id) name = 'Hero';
    const k = used.get(name) ?? 0; used.set(name, k + 1); if (k) name += k + 1;
    const { slots, shape } = slotsOf(n);
    return { name, tree: n, slots, shape: createHash('sha256').update(shape).digest('hex').slice(0, 16) };
  });
}

const q = (s: string) => JSON.stringify(s);
/** JSX printer. Text and user attributes come from props (t: string[]); React escapes them. */
function jsx(n: VNode | string, c: { i: number }, ind: string): string {
  if (typeof n === 'string') return `${ind}{t[${c.i++}]}`;
  const at = Object.entries(n.attrs).filter(([, v]) => live(v)).map(([k, v]) => {
    const name = JSX_NAME[k] ?? k;
    if (USER_ATTR.has(k)) return ` ${name}={t[${c.i++}]}`;
    return v === true ? ` ${name}` : ` ${name}=${q(String(v))}`;
  }).join('');
  const kids = flat(n.children);
  if (VOID.has(n.tag) || !kids.length) return `${ind}<${n.tag}${at} />`;
  return `${ind}<${n.tag}${at}>\n${kids.map(k => jsx(k, c, ind + '  ')).join('\n')}\n${ind}</${n.tag}>`;
}
/** Vue template printer. {{ }} escapes text; :attr binds user attributes. */
function vue(n: VNode | string, c: { i: number }, ind: string): string {
  if (typeof n === 'string') return `${ind}{{ t[${c.i++}] }}`;
  const at = Object.entries(n.attrs).filter(([, v]) => live(v)).map(([k, v]) => {
    if (USER_ATTR.has(k)) return ` :${k}="t[${c.i++}]"`;
    return v === true ? ` ${k}` : ` ${k}=${q(String(v))}`;
  }).join('');
  const kids = flat(n.children);
  if (VOID.has(n.tag)) return `${ind}<${n.tag}${at} />`;
  if (!kids.length) return `${ind}<${n.tag}${at}></${n.tag}>`;
  // Mixed text and tags print inline: a line break there would become a visible space in Vue.
  if (kids.some(k => typeof k === 'string')) return `${ind}<${n.tag}${at}>${kids.map(k => vue(k, c, '').trim()).join('')}</${n.tag}>`;
  return `${ind}<${n.tag}${at}>\n${kids.map(k => vue(k, c, ind + '  ')).join('\n')}\n${ind}</${n.tag}>`;
}

export type Project = { files: Record<string, string>; parts: number; components: number; dedupHits: number };

/** Hash-consing lite: parts with the same shape share one component; each use passes its own slots. */
function components(parts: Part[]) {
  const byShape = new Map<string, Part>();
  for (const p of parts) if (!byShape.has(p.shape)) byShape.set(p.shape, p);
  const comp = (p: Part) => byShape.get(p.shape)!.name;
  return { byShape, comp, hits: parts.length - byShape.size };
}

const content = (parts: Part[]) => JSON.stringify(Object.fromEntries(parts.map(p => [p.name, p.slots.map(s => s.value)])), null, 2) + '\n';

export function emitReact(root: VNode, css: string, title: string): Project {
  const parts = splitParts(root), { byShape, comp, hits } = components(parts);
  const files: Record<string, string> = {};
  for (const p of byShape.values())
    files[`src/components/${p.name}.jsx`] = `export default function ${p.name}({ t }) {\n  return (\n${jsx(p.tree, { i: 0 }, '    ')}\n  );\n}\n`;
  const imports = [...byShape.values()].map(p => `import ${p.name} from './components/${p.name}.jsx';`).join('\n');
  files['src/content.json'] = content(parts);
  files['src/page.css'] = css;
  files['src/App.jsx'] = `${imports}\nimport c from './content.json';\n\nexport default function App() {\n  return (\n    <div className=${q(String(root.attrs.class ?? ''))}>\n${parts.map(p => `      <${comp(p)} t={c[${q(p.name)}]} />`).join('\n')}\n    </div>\n  );\n}\n`;
  files['src/main.jsx'] = `import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './page.css';\n\ncreateRoot(document.getElementById('root')).render(<App />);\n`;
  files['index.html'] = `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title.replace(/[<&]/g, '')}</title><style>body{margin:0}</style></head>\n<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>\n</html>\n`;
  return { files, parts: parts.length, components: byShape.size, dedupHits: hits };
}

export function emitVue(root: VNode, css: string, title: string): Project {
  const parts = splitParts(root), { byShape, comp, hits } = components(parts);
  const files: Record<string, string> = {};
  for (const p of byShape.values())
    files[`src/components/${p.name}.vue`] = `<script setup>\ndefineProps({ t: Array });\n</script>\n\n<template>\n${vue(p.tree, { i: 0 }, '  ')}\n</template>\n`;
  files['src/content.json'] = content(parts);
  files['src/page.css'] = css;
  files['src/App.vue'] = `<script setup>\n${[...byShape.values()].map(p => `import ${p.name} from './components/${p.name}.vue';`).join('\n')}\nimport c from './content.json';\n</script>\n\n<template>\n  <div class=${q(String(root.attrs.class ?? ''))}>\n${parts.map(p => `    <${comp(p)} :t="c['${p.name}']" />`).join('\n')}\n  </div>\n</template>\n`;
  files['src/main.js'] = `import { createApp } from 'vue';\nimport App from './App.vue';\nimport './page.css';\n\ncreateApp(App).mount('#app');\n`;
  files['index.html'] = `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title.replace(/[<&]/g, '')}</title><style>body{margin:0}</style></head>\n<body><div id="app"></div><script type="module" src="/src/main.js"></script></body>\n</html>\n`;
  return { files, parts: parts.length, components: byShape.size, dedupHits: hits };
}
