// DOMPurify adapter (used under Apache-2.0 of its MPL-2.0 OR Apache-2.0 licence). Main thread: it needs the DOM.
// It uses the self-hosted copy the page already loads first (app/layout.tsx), the same instance behind the
// Trusted Types policy, so there is one DOMPurify on the page. It adds no hooks to that shared instance:
// links, checkboxes and images are tidied on the returned fragment instead. Ids get DOMPurify's
// user-content- prefix (as on GitHub) so a document cannot shadow the page's own ids; #links follow it.
import { EngineError, type Engine } from '../types';

export type PurifyInput = { op: 'markdown'; html: string };
export type PurifyOutput = { html: string; removed: number };

type Purify = {
  isSupported: boolean;
  sanitize(dirty: string, cfg: Record<string, unknown>): DocumentFragment;
  removed: { element?: Node }[];
};
export const MAX_CHARS = 50_000_000;

/** Tags a Markdown document can produce (GitHub-flavoured). No forms, media, frames, SVG, MathML or style. */
export const TAGS = ['a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'hr', 'i', 'img', 'input', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'];
export const ATTRS = ['align', 'alt', 'checked', 'class', 'colspan', 'disabled', 'href', 'id', 'lang', 'open', 'rowspan', 'src', 'start', 'title', 'type'];
const SAFE_LINK = /^(?:https?:|mailto:|#|\/(?!\/)|\.{0,2}\/|[^:/?#]+(?:[/?#]|$))/i;
const SAFE_IMG = /^(?:https?:|data:image\/(?:png|jpeg|gif|webp|avif);|blob:|\/(?!\/)|\.{0,2}\/|[^:/?#]+(?:[/?#]|$))/i;

const lib = (): Purify => {
  const p = (globalThis as { DOMPurify?: Purify }).DOMPurify;
  if (!p?.isSupported) throw new EngineError('This tool could not load its HTML cleaner. Reload the page and try again.');
  return p;
};

export const dompurify: Engine<PurifyInput, PurifyOutput> = {
  id: 'dompurify',
  license: 'Apache-2.0',
  runtime: 'js',
  async load() { lib(); },
  async run(input) {
    if (input?.op !== 'markdown' || typeof input.html !== 'string') throw new EngineError('Unknown operation');
    if (input.html.length > MAX_CHARS) throw new EngineError('That document is too long for this tab.');
    const p = lib();
    const frag = p.sanitize(input.html, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, SANITIZE_NAMED_PROPS: true, RETURN_DOM_FRAGMENT: true });
    // The parse wrapper (body) is reported as removed; only count what came from the document.
    let removed = p.removed.filter(r => !(r.element && /^(?:HTML|HEAD|BODY)$/.test(r.element.nodeName))).length;
    for (const a of frag.querySelectorAll('a')) {
      const href = a.getAttribute('href');
      if (href !== null && !SAFE_LINK.test(href.trim())) { a.removeAttribute('href'); removed++; }
      else if (href?.startsWith('#') && href.length > 1 && !href.startsWith('#user-content-')) a.setAttribute('href', '#user-content-' + href.slice(1));
      if (/^https?:/i.test(a.getAttribute('href') ?? '')) { a.setAttribute('rel', 'noopener noreferrer'); a.setAttribute('target', '_blank'); }
    }
    for (const img of frag.querySelectorAll('img')) {
      const src = img.getAttribute('src');
      if (src !== null && !SAFE_IMG.test(src.trim())) { img.removeAttribute('src'); removed++; }
    }
    // Task-list boxes only: a disabled checkbox. Any other input is dropped.
    for (const el of frag.querySelectorAll('input')) {
      if ((el.getAttribute('type') ?? '').toLowerCase() !== 'checkbox') { el.remove(); removed++; continue; }
      el.setAttribute('disabled', '');
    }
    const box = document.createElement('div');
    box.append(frag);
    return { html: box.innerHTML, removed };
  },
};
