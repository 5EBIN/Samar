// @vitest-environment jsdom
// Every path that puts HTML into the page, copies it or saves it: no on* attribute survives, and none is ever handed to
// a parser in the page (DOMPurify's DOMParser included), because Chromium reports a CSP violation for each one it builds.
// Paths: guide/post/legal bodies (build sanitiser, then SafeHtml "content"); the Markdown preview (marked, the
// dompurify engine, then SafeHtml "markdown"); the Markdown tool's HTML view and Copy HTML (the engine's string, shown
// as text); and Save .html (htmlDocument around that string).
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { trustedHtml } from '@/core/trusted-html';
import { renderBody, sanitizeHtml } from '@/lib/content/render';
import { htmlDocument, markdown, toHtml } from '@/tools/markdown/tool';
import { nodeCtx } from '../helpers-tools';
import { readJson } from '../helpers';

/** on* attributes a standards parser builds from this HTML (jsdom uses the HTML standard's parser, scripting off). */
function handlers(html: string): string[] {
  const win = new JSDOM(html).window;
  const found: string[] = [];
  const walk = (root: ParentNode) => {
    for (const el of root.querySelectorAll('*')) {
      for (const a of el.attributes) if (a.name.toLowerCase().startsWith('on')) found.push(`${el.localName}[${a.name}]`);
      const c = (el as HTMLTemplateElement).content;
      if (el.localName === 'template' && c && typeof c.querySelectorAll === 'function') walk(c);
    }
  };
  walk(win.document);
  win.close();
  return found;
}

const PAYLOADS = [
  '<img src=x onerror="window.__pwned=1">',
  '<svg onload="alert(1)"><circle/></svg>',
  '<p ONMOUSEOVER=1 title="a">x</p>',
  '<img/onerror=alert(1)>',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  '<!-- <a title=" --><img onerror=x>" -->',
  '<details open ontoggle=alert(1)>x</details>',
  '<a href="https://example.com" onclick="x()">web</a>',
];

// The page's one DOMPurify, wrapped so the test sees every string handed to its parser.
let seen: string[] = [];
beforeEach(() => {
  seen = [];
  const p = createDOMPurify(window);
  const real = p.sanitize.bind(p);
  (p as { sanitize: unknown }).sanitize = (dirty: string, cfg: Record<string, unknown>) => { seen.push(String(dirty)); return real(dirty, cfg); };
  (globalThis as { DOMPurify?: unknown }).DOMPurify = p;
});
afterEach(() => { delete (globalThis as { DOMPurify?: unknown }).DOMPurify; });
const parserSawNone = () => { expect(seen.length).toBeGreaterThan(0); for (const s of seen) expect(handlers(s), s).toEqual([]); };

describe('no on* attribute reaches a parser or the output', () => {
  it.each(PAYLOADS)('guide, post and legal bodies (build sanitiser): %s', p => {
    expect(handlers(sanitizeHtml(p))).toEqual([]);
    expect(handlers(renderBody(`Hello\n\n${p}\n\nBye`))).toEqual([]);
  });
  it('every generated guide, post and legal page', () => {
    const c = readJson<{ guides: { html: string }[]; posts: { html: string }[]; legal: { html: string }[] }>('.generated/content.json');
    for (const d of [...c.guides, ...c.posts, ...c.legal]) expect(handlers(d.html)).toEqual([]);
  });
  it.each(['content', 'markdown'] as const)('SafeHtml %s profile (trustedHtml), even if handed raw handlers', profile => {
    for (const p of PAYLOADS) expect(handlers(String(trustedHtml(p, profile))), p).toEqual([]);
    parserSawNone();
  });
  it.each(PAYLOADS)('Markdown preview, HTML view and Copy HTML (marked, then the dompurify engine): %s', async p => {
    const r = await toHtml(nodeCtx, `# T\n\n${p}\n\ntext`);
    expect(handlers(r.html)).toEqual([]);
    // marked escapes some of these as text (e.g. <img/onerror>); otherwise the handler was stripped and counted.
    expect(r.removed > 0 || r.html.includes('&lt;')).toBe(true);
    parserSawNone();
    // The preview writes the same string again through trustedHtml.
    seen = [];
    expect(handlers(String(trustedHtml(r.html, 'markdown')))).toEqual([]);
    parserSawNone();
  });
  it('Save .html: the saved document has no handlers', async () => {
    const r = await toHtml(nodeCtx, PAYLOADS.join('\n\n'));
    expect(handlers(htmlDocument(r.html))).toEqual([]);
    const out = await markdown.pipeline(nodeCtx, [], { text: PAYLOADS.join('\n\n') });
    expect(handlers(new TextDecoder().decode(out.files![0]!.bytes))).toEqual([]);
    parserSawNone();
  });
});
