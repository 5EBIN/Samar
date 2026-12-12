// Removes inline event-handler attributes (on*) from HTML text, before any browser parser sees it.
//
// Why this exists: under the site's CSP, Chromium reports a script-src-attr violation the moment any parser in the
// page builds an element with an on* attribute, even an inert one: DOMParser inside DOMPurify, and the browser's own
// Sanitizer API, both report it, though nothing runs and the attribute never reaches the page. So handlers are taken
// out of the text first, in the worker. DOMPurify is still the security boundary: it runs afterwards on everything,
// and this pass only removes characters, so it can never make HTML less safe.
//
// The text is scanned three ways, and an attribute is removed if any reading sees it as an on* attribute:
//   1. spec reading: comments, raw-text elements (script, style, textarea, title, ...), SVG/MathML content;
//   2. every "<letter" starts a tag, quotes respected (catches tags a misjudged comment or raw text would hide);
//   3. every "<letter" starts a tag, quotes ignored (catches tags a stray quote would swallow).
// The three passes repeat until none removes anything. A removed attribute becomes one space, so no new attribute
// name can be formed by joining its neighbours.

const WS = /[\t\n\f\r ]/;
const isWs = (c: string | undefined) => c !== undefined && WS.test(c);
const isAlpha = (c: string | undefined) => c !== undefined && /[A-Za-z]/.test(c);

// Elements whose content the HTML parser reads as text (in HTML content only). noscript is left out: DOMParser and
// DOMPurify parse with scripting off, so its content is markup.
const RAW = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'textarea', 'title']);
// Start tags that end SVG/MathML content (HTML spec, "parsing tokens in foreign content").
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small',
  'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var', 'font']);

type Span = [number, number];
type Mode = 'spec' | 'quotes' | 'loose';

/** One start or end tag read from i (just after "<"). Returns where it ends, its name and its on* attribute spans. */
function readTag(s: string, i: number, loose: boolean): { end: number; name: string; selfClosing: boolean; handlers: Span[] } {
  const n = s.length;
  let j = i;
  while (j < n && !isWs(s[j]) && s[j] !== '/' && s[j] !== '>') j++;
  const name = s.slice(i, j).toLowerCase();
  const handlers: Span[] = [];
  let selfClosing = false;
  while (j < n) {
    const c = s[j];
    if (isWs(c)) { j++; continue; }
    if (c === '>') return { end: j + 1, name, selfClosing, handlers };
    if (c === '/') { selfClosing = s[j + 1] === '>'; j++; continue; }
    // Attribute name: a leading "=" belongs to the name; then up to whitespace, "/", ">" or "=".
    const a = j;
    j++;
    while (j < n && !isWs(s[j]) && s[j] !== '/' && s[j] !== '>' && s[j] !== '=') j++;
    const attr = s.slice(a, j).toLowerCase();
    let k = j;
    while (k < n && isWs(s[k])) k++;
    let valueEnd = j;
    if (s[k] === '=') {
      k++;
      while (k < n && isWs(s[k])) k++;
      const q = s[k];
      if (!loose && (q === '"' || q === "'")) {
        const close = s.indexOf(q, k + 1);
        valueEnd = close < 0 ? n : close + 1;
      } else if (q !== '>') {
        while (k < n && !isWs(s[k]) && s[k] !== '>') k++;
        valueEnd = k;
      } else valueEnd = k;
      j = valueEnd;
    }
    if (attr.startsWith('on')) handlers.push([a, valueEnd]);
    selfClosing = false;
  }
  return { end: n, name, selfClosing, handlers };
}

/** Finds on* attribute spans in one reading of the text. */
function scan(s: string, mode: Mode): Span[] {
  const out: Span[] = [];
  const n = s.length;
  const foreign: string[] = []; // open svg/math elements (spec reading only)
  let i = 0;
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    const c = s[lt + 1];
    if (mode === 'spec' && c === '!') {
      if (s.startsWith('<!--', lt)) {
        if (s.startsWith('<!-->', lt)) { i = lt + 5; continue; }
        if (s.startsWith('<!--->', lt)) { i = lt + 6; continue; }
        const e1 = s.indexOf('-->', lt + 4), e2 = s.indexOf('--!>', lt + 4);
        const e = e1 < 0 ? e2 : e2 < 0 ? e1 : Math.min(e1, e2);
        i = e < 0 ? n : e + (e === e1 ? 3 : 4);
        continue;
      }
      if (foreign.length && s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt + 9); i = e < 0 ? n : e + 3; continue; }
      const e = s.indexOf('>', lt + 2); i = e < 0 ? n : e + 1; continue; // doctype or bogus comment
    }
    if (mode === 'spec' && c === '?') { const e = s.indexOf('>', lt + 2); i = e < 0 ? n : e + 1; continue; }
    if (c === '/') {
      if (isAlpha(s[lt + 2])) {
        const t = readTag(s, lt + 2, mode === 'loose');
        if (mode === 'spec' && foreign.length && t.name === foreign[foreign.length - 1]) foreign.pop();
        i = t.end; continue;
      }
      if (mode === 'spec' && s[lt + 2] !== '>') { const e = s.indexOf('>', lt + 2); i = e < 0 ? n : e + 1; continue; }
      i = lt + 2; continue;
    }
    if (!isAlpha(c)) { i = lt + 1; continue; }
    const t = readTag(s, lt + 1, mode === 'loose');
    out.push(...t.handlers);
    i = t.end;
    if (mode !== 'spec') continue;
    if (foreign.length) {
      if (BREAKOUT.has(t.name)) foreign.length = 0;
      else if ((t.name === 'svg' || t.name === 'math') && !t.selfClosing) foreign.push(t.name);
      continue;
    }
    if ((t.name === 'svg' || t.name === 'math') && !t.selfClosing) { foreign.push(t.name); continue; }
    if (t.name === 'plaintext') break; // the rest of the document is text
    if (RAW.has(t.name)) {
      // Raw text runs to the first "</name" followed by whitespace, "/" or ">" (case-insensitive).
      const re = new RegExp(`</${t.name}[\\t\\n\\f\\r />]`, 'gi');
      re.lastIndex = i;
      const m = re.exec(s);
      i = m ? m.index : n;
    }
  }
  return out;
}

/** Replaces each span with one space. Overlapping spans are merged. */
function cut(s: string, spans: Span[]): string {
  spans.sort((a, b) => a[0] - b[0]);
  let out = '', at = 0;
  for (const [a, b] of spans) {
    if (b <= at) continue;
    const from = Math.max(a, at);
    out += s.slice(at, from) + (from === a ? ' ' : '');
    at = b;
  }
  return out + s.slice(at);
}

/** HTML text with every inline event-handler attribute removed, and how many were removed. */
export function stripHandlers(html: string): { html: string; removed: number } {
  let s = html, removed = 0;
  for (let round = 0; round < 50; round++) {
    let changed = false;
    for (const mode of ['spec', 'quotes', 'loose'] as const) {
      const spans = scan(s, mode);
      if (spans.length) { s = cut(s, spans); removed += spans.length; changed = true; }
    }
    if (!changed) return { html: s, removed };
  }
  // Pathological input that keeps producing handlers: show it as text instead.
  return { html: s.replace(/&/g, '&amp;').replace(/</g, '&lt;'), removed: removed + 1 };
}
