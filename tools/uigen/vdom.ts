// A tiny element tree for generated pages. One tree, two outputs:
// - toHtml: an escaped string for the exported file;
// - toDom: real DOM nodes built with createElement and text nodes, so the preview never parses HTML
//   (no innerHTML, no Trusted Types sink, no inline style attribute).
export type Attrs = Record<string, string | number | boolean | null | undefined>;
export type Child = VNode | string | number | null | undefined | false | Child[];
export type VNode = { tag: string; attrs: Attrs; children: Child[] };

export const h = (tag: string, attrs: Attrs | null, ...children: Child[]): VNode => ({ tag, attrs: attrs ?? {}, children });

const TAG = /^[a-z][a-z0-9]*$/;
const ATTR = /^(?:class|lang|open|aria-[a-z]+|colspan|alt|width|height|src|href|id|dir)$/;
/** Links a page may hold: https addresses, phone and mail links the user typed, and links to its own sections. Never
 * javascript:, data: or http: (Sebin, 2026-12-13: phone, email and social links in the brief). */
export const HREF = /^(?:https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d{2,5})?(?:[/?#][^\s"'<>\\]*)?|tel:\+?[0-9]{3,20}|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|#[a-z][a-z0-9-]{0,30})$/i;
const ID = /^[a-z][a-z0-9-]{0,30}$/;
/** The only image a page may hold: the user's own picture, inline. No other address, no SVG (it can carry script). */
export const IMG_SRC = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const VOID = new Set(['br', 'hr', 'img', 'meta', 'input']);

export const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;');

function check(n: VNode) {
  if (!TAG.test(n.tag)) throw new Error('Bad tag ' + n.tag);
  for (const [k, v] of Object.entries(n.attrs)) {
    if (v == null || v === false || v === '') continue; // not written out (toHtml and toDom drop it)
    if (!ATTR.test(k)) throw new Error('Attribute not allowed: ' + k);
    if (k === 'src' && (n.tag !== 'img' || !IMG_SRC.test(String(v)))) throw new Error('Image source not allowed');
    if ((k === 'width' || k === 'height') && !/^\d{1,5}$/.test(String(v))) throw new Error('Bad size');
    if (k === 'href' && (n.tag !== 'a' || !HREF.test(String(v)))) throw new Error('Link not allowed');
    if (k === 'id' && !ID.test(String(v))) throw new Error('Bad id');
    if (k === 'dir' && v !== 'auto' && v !== 'rtl' && v !== 'ltr') throw new Error('Bad dir');
  }
}
const flat = (c: Child[]): (VNode | string)[] => c.flatMap(x => x == null || x === false ? [] : Array.isArray(x) ? flat(x) : typeof x === 'object' ? [x] : [String(x)]);

export function toHtml(n: Child): string {
  if (Array.isArray(n)) return n.map(toHtml).join('');
  if (n == null || n === false) return '';
  if (typeof n !== 'object') return escText(String(n));
  check(n);
  const a = Object.entries(n.attrs).filter(([, v]) => v != null && v !== false && v !== '')
    .map(([k, v]) => (v === true ? ' ' + k : ` ${k}="${escAttr(String(v))}"`)).join('');
  return `<${n.tag}${a}>` + (VOID.has(n.tag) ? '' : flat(n.children).map(toHtml).join('') + `</${n.tag}>`);
}

export function toDom(n: Child, doc: Document): Node {
  if (Array.isArray(n)) { const f = doc.createDocumentFragment(); for (const c of flat(n)) f.append(toDom(c, doc)); return f; }
  if (n == null || n === false) return doc.createDocumentFragment();
  if (typeof n !== 'object') return doc.createTextNode(String(n));
  check(n);
  const el = doc.createElement(n.tag);
  for (const [k, v] of Object.entries(n.attrs)) if (v != null && v !== false && v !== '') el.setAttribute(k, v === true ? '' : String(v));
  for (const c of flat(n.children)) el.append(toDom(c, doc));
  return el;
}

/** Plain text of a tree, for tests and the page title. */
export const textOf = (n: Child): string => Array.isArray(n) ? n.map(textOf).join('') : n == null || n === false ? '' : typeof n === 'object' ? flat(n.children).map(textOf).join('') : String(n);
