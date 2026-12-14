// Build-time Markdown/HTML rendering for guides, blog posts and legal pages.
// Output is sanitised with DOMPurify (jsdom window) at build, so the site never ships unsanitised content HTML.
import { Marked } from 'marked';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';
import { CONTENT_ATTRS, CONTENT_TAGS } from './allowed.ts'; // .ts: scripts/build-content.mjs runs this file in Node directly

const purify = createDOMPurify(new JSDOM('').window as unknown as Window & typeof globalThis);

purify.addHook('afterSanitizeAttributes', node => {
  // A wide table's scroll box must be reachable by keyboard (axe scrollable-region-focusable, WCAG 2.1.1).
  if (node.tagName === 'DIV' && node.classList.contains('scroll')) { node.setAttribute('tabindex', '0'); node.setAttribute('role', 'region'); node.setAttribute('aria-label', 'Table'); }
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    if (/^https?:\/\//i.test(href)) { node.setAttribute('rel', 'noopener noreferrer'); node.setAttribute('target', '_blank'); }
    else if (!href.startsWith('/') && !href.startsWith('#') && !href.startsWith('mailto:')) node.removeAttribute('href');
  }
});

const md = new Marked({ gfm: true, async: false });

export function sanitizeHtml(html: string): string {
  return purify.sanitize(html, { ALLOWED_TAGS: CONTENT_TAGS, ALLOWED_ATTR: CONTENT_ATTRS, ALLOW_DATA_ATTR: false });
}

export function renderBody(body: string): string {
  return sanitizeHtml(md.parse(body) as string);
}
