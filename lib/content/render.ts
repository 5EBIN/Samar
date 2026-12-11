// Build-time Markdown/HTML rendering for guides, blog posts and legal pages.
// Output is sanitised with DOMPurify (jsdom window) at build, so the site never ships unsanitised content HTML.
import { Marked } from 'marked';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const purify = createDOMPurify(new JSDOM('').window as unknown as Window & typeof globalThis);
const ALLOWED_TAGS = ['a', 'b', 'strong', 'i', 'em', 'p', 'br', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'div', 'span', 'code', 'pre', 'blockquote', 'hr', 'kbd', 'small', 'sup', 'sub', 'figure', 'figcaption'];
const ALLOWED_ATTR = ['href', 'class', 'title', 'colspan', 'rowspan', 'id'];

purify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    if (/^https?:\/\//i.test(href)) { node.setAttribute('rel', 'noopener noreferrer'); node.setAttribute('target', '_blank'); }
    else if (!href.startsWith('/') && !href.startsWith('#') && !href.startsWith('mailto:')) node.removeAttribute('href');
  }
});

const md = new Marked({ gfm: true, async: false });

export function sanitizeHtml(html: string): string {
  return purify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: [...ALLOWED_ATTR, 'rel', 'target'], ALLOW_DATA_ATTR: false });
}

export function renderBody(body: string): string {
  return sanitizeHtml(md.parse(body) as string);
}
