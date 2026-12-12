// DOMPurify adapter (used under Apache-2.0 of its MPL-2.0 OR Apache-2.0 licence). Main thread: it needs the DOM.
// It uses the self-hosted copy the page already loads first (app/layout.tsx), the same instance
// core/trusted-html.ts writes HTML through, so there is one DOMPurify (and one 'dompurify'
// policy) on the page. It adds no hooks to that shared instance:
// links, checkboxes and images are tidied on the returned fragment instead. Ids get DOMPurify's
// user-content- prefix (as on GitHub) so a document cannot shadow the page's own ids; #links follow it.
import { stripHandlers } from '@/lib/strip-handlers';
import { EngineError, type Engine } from '../types';
import { ATTRS, TAGS } from './allowed';

export type PurifyInput = { op: 'markdown'; html: string };
export type PurifyOutput = { html: string; removed: number };

type Purify = {
  isSupported: boolean;
  sanitize(dirty: string, cfg: Record<string, unknown>): DocumentFragment;
  removed: { element?: Node }[];
};
export const MAX_CHARS = 50_000_000;

export { ATTRS, TAGS };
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
    // Handlers come out of the text first: any parser in the page, DOMPurify's included, makes Chromium report a CSP
    // violation for an on* attribute it builds, even inertly (lib/strip-handlers.ts).
    const pre = stripHandlers(input.html);
    const frag = p.sanitize(pre.html, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, SANITIZE_NAMED_PROPS: true, RETURN_DOM_FRAGMENT: true });
    // The parse wrapper (body) is reported as removed; only count what came from the document.
    let removed = pre.removed + p.removed.filter(r => !(r.element && /^(?:HTML|HEAD|BODY)$/.test(r.element.nodeName))).length;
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
