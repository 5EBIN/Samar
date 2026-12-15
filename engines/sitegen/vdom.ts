// A tiny element tree for generated pages. One tree, two outputs:
// - toHtml: an escaped string for the exported file;
// - toDom: real DOM nodes built with createElement and text nodes, so the preview never parses HTML
//   (no innerHTML, no Trusted Types sink, no inline style attribute).
export type Attrs = Record<string, string | number | boolean | null | undefined>;
export type Child = VNode | string | number | null | undefined | false | Child[];
export type VNode = { tag: string; attrs: Attrs; children: Child[] };

export const h = (tag: string, attrs: Attrs | null, ...children: Child[]): VNode => ({ tag, attrs: attrs ?? {}, children });

const TAG = /^[a-z][a-z0-9]*$/;
const ATTR = /^(?:class|lang|open|aria-[a-z]+|colspan|alt|width|height|src|href|id|dir|data-(?:sec|f|slot)|action|method|enctype|name|type|for|required|autocomplete|rows)$/;
/** Links a page may hold: https addresses, phone and mail links the user typed, and links to its own sections. Never
 * javascript:, data: or http: (Sebin, 2026-12-13: phone, email and social links in the brief). */
export const HREF = /^(?:https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d{2,5})?(?:[/?#][^\s"'<>\\]*)?|tel:\+?[0-9]{3,20}|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|#[a-z][a-z0-9-]{0,30})$/i;
/** Links between the pages of a Website maker site (group 11): a page's own file name, relative, with an optional
 * section. Kept apart from HREF so the landing page generator's rule is unchanged. */
export const PAGE_HREF = /^(?:index|[a-z][a-z0-9-]{0,30})\.html(?:#[a-z][a-z0-9-]{0,30})?$/;
/** Where a form may send: an https endpoint the user typed, or their own email address (Sebin, 12-15, part 6H). */
export const FORM_ACTION = /^(?:https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d{2,5})?(?:\/[^\s"'<>\\]*)?|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})$/i;
const ID = /^[a-z][a-z0-9-]{0,30}$/;
/** The only image a page may hold: the user's own picture, inline. No other address, no SVG (it can carry script). */
export const IMG_SRC = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
/** A Website maker export over 2 MB of images keeps them as files beside the pages: images/<name>.<ext>, relative. */
export const IMG_FILE = /^images\/[a-z0-9][a-z0-9-]{0,40}\.(?:webp|jpg|png)$/;
const VOID = new Set(['br', 'hr', 'img', 'meta', 'input']);
/** Inline SVG for the generated artwork (Sebin, 2026-12-13, group 7): shapes only. No script, no style, no links, no
 * <use>, no <image>, no foreignObject; colours come from classes in the page's own style sheet. */
export const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'polygon', 'line']);
const SVG_NS = 'http://www.w3.org/2000/svg';
const NUM = /^-?\d{1,5}(?:\.\d{1,2})?$/;
const SVG_ATTR: Record<string, RegExp> = {
  viewBox: /^\d{1,5} \d{1,5} \d{1,5} \d{1,5}$/, preserveAspectRatio: /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max) (?:meet|slice))$/,
  // Path data: command letters and numbers only (the icon set needs arcs and H/V/S/T, group 10); no other letters,
  // so no url(), quote or bracket can get in.
  focusable: /^false$/, d: /^[MLHVCSQTAZmlhvcsqtaz0-9 .,-]{1,20000}$/, points: /^[0-9 .,-]{1,4000}$/,
  cx: NUM, cy: NUM, r: NUM, rx: NUM, ry: NUM, x: NUM, y: NUM, x1: NUM, y1: NUM, x2: NUM, y2: NUM, width: NUM, height: NUM,
};

export const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;');

function check(n: VNode, inSvg = false) {
  if (!TAG.test(n.tag)) throw new Error('Bad tag ' + n.tag);
  if (inSvg !== (n.tag !== 'svg' && SVG_TAGS.has(n.tag))) throw new Error(inSvg ? 'Tag not allowed in SVG: ' + n.tag : 'SVG tag outside <svg>: ' + n.tag);
  if (n.tag === 'svg' || inSvg) {
    for (const [k, v] of Object.entries(n.attrs)) {
      if (v == null || v === false || v === '') continue;
      if (k === 'class' || k === 'aria-hidden') continue;
      if (!SVG_ATTR[k]?.test(String(v))) throw new Error('SVG attribute not allowed: ' + k);
    }
    return;
  }
  for (const [k, v] of Object.entries(n.attrs)) {
    if (v == null || v === false || v === '') continue; // not written out (toHtml and toDom drop it)
    if (!ATTR.test(k)) throw new Error('Attribute not allowed: ' + k);
    if (k === 'src' && (n.tag !== 'img' || !(IMG_SRC.test(String(v)) || IMG_FILE.test(String(v))))) throw new Error('Image source not allowed');
    if ((k === 'width' || k === 'height') && !/^\d{1,5}$/.test(String(v))) throw new Error('Bad size');
    if (k === 'href' && (n.tag !== 'a' || !(HREF.test(String(v)) || PAGE_HREF.test(String(v))))) throw new Error('Link not allowed');
    if (k === 'action' && (n.tag !== 'form' || !FORM_ACTION.test(String(v)))) throw new Error('Form address not allowed');
    if (k === 'method' && (n.tag !== 'form' || (v !== 'post' && v !== 'get'))) throw new Error('Bad form method');
    if (k === 'enctype' && (n.tag !== 'form' || v !== 'text/plain')) throw new Error('Bad form encoding');
    if (k === 'type' && !((n.tag === 'input' && /^(?:text|email|tel)$/.test(String(v))) || (n.tag === 'button' && v === 'submit'))) throw new Error('Bad type');
    if ((k === 'name' || k === 'for' || k === 'autocomplete') && !/^[a-z][a-z0-9_-]{0,30}$/.test(String(v))) throw new Error('Bad ' + k);
    if (k === 'rows' && !/^\d{1,2}$/.test(String(v))) throw new Error('Bad rows');
    if (k === 'data-slot' && !/^(?:hero|gallery-\d{1,2}|item-\d{1,3})$/.test(String(v))) throw new Error('Bad slot');
    if (k === 'id' && !ID.test(String(v))) throw new Error('Bad id');
    if (k === 'dir' && v !== 'auto' && v !== 'rtl' && v !== 'ltr') throw new Error('Bad dir');
  }
}
const flat = (c: Child[]): (VNode | string)[] => c.flatMap(x => x == null || x === false ? [] : Array.isArray(x) ? flat(x) : typeof x === 'object' ? [x] : [String(x)]);

/** The HTML file. Never carries the preview's drop targets (data-slot, part 4): every HTML export goes through here. */
export function toHtml(n: Child, inSvg = false): string {
  if (Array.isArray(n)) return n.map(x => toHtml(x, inSvg)).join('');
  if (n == null || n === false) return '';
  if (typeof n !== 'object') return escText(String(n));
  check(n, inSvg);
  const svg = inSvg || n.tag === 'svg';
  const a = Object.entries(n.attrs).filter(([k, v]) => v != null && v !== false && v !== '' && k !== 'data-slot')
    .map(([k, v]) => (v === true ? ' ' + k : ` ${k}="${escAttr(String(v))}"`)).join('');
  return `<${n.tag}${a}>` + (VOID.has(n.tag) ? '' : flat(n.children).map(x => toHtml(x, svg)).join('') + `</${n.tag}>`);
}

export function toDom(n: Child, doc: Document, inSvg = false): Node {
  if (Array.isArray(n)) { const f = doc.createDocumentFragment(); for (const c of flat(n)) f.append(toDom(c, doc, inSvg)); return f; }
  if (n == null || n === false) return doc.createDocumentFragment();
  if (typeof n !== 'object') return doc.createTextNode(String(n));
  check(n, inSvg);
  const svg = inSvg || n.tag === 'svg';
  const el = svg ? doc.createElementNS(SVG_NS, n.tag) : doc.createElement(n.tag);
  for (const [k, v] of Object.entries(n.attrs)) if (v != null && v !== false && v !== '') el.setAttribute(k, v === true ? '' : String(v));
  for (const c of flat(n.children)) el.append(toDom(c, doc, svg));
  return el;
}

/** Plain text of a tree, for tests and the page title. */
export const textOf = (n: Child): string => Array.isArray(n) ? n.map(textOf).join('') : n == null || n === false ? '' : typeof n === 'object' ? flat(n.children).map(textOf).join('') : String(n);
