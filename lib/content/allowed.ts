// Tags and attributes a guide, blog post or legal page may contain. Shared by the build-time sanitiser
// (lib/content/render.ts) and the browser's Trusted Types step (core/trusted-html.ts), so both agree.
export const CONTENT_TAGS = ['a', 'b', 'strong', 'i', 'em', 'p', 'br', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'div', 'span', 'code', 'pre', 'blockquote', 'hr', 'kbd', 'small', 'sup', 'sub', 'figure', 'figcaption'];
export const CONTENT_ATTRS = ['href', 'class', 'title', 'colspan', 'rowspan', 'id', 'rel', 'target'];
