// Security test 6: content HTML is sanitised at build; in the browser the default policy refuses every raw HTML string,
// and the app's one HTML writer (core/trusted-html.ts) cleans again with DOMPurify and hands React TrustedHTML. Per-tool "renders as text" tests come with each port (M2/M3).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { trustedHtml } from '@/core/trusted-html';
import { renderBody, sanitizeHtml } from '@/lib/content/render';
import { loadTrustedTypesPolicy, readJson, windowWithPurify } from '../helpers';

const PAYLOADS = [
  '<img src=x onerror="alert(1)">',
  '<svg onload="alert(1)"><circle/></svg>',
  '<a href="javascript:alert(1)">click</a>',
  '<a href="JaVaScRiPt:alert(1)">click</a>',
  '<iframe src="https://evil.example"></iframe>',
  '<script>alert(1)</script>',
  '<form action="https://evil.example"><input name=q></form>',
  '<div style="background:url(https://evil.example/x)">x</div>',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
];
const bad = (html: string) => /onerror|onload|javascript:|<script|<iframe|<form|evil\.example|<svg/i.test(html);

describe('build-time content sanitiser', () => {
  it.each(PAYLOADS)('neutralises %s', p => {
    expect(bad(sanitizeHtml(p))).toBe(false);
    expect(bad(renderBody(`Hello\n\n${p}\n\n[link](javascript:alert(1))`))).toBe(false);
  });
  it('keeps ordinary links and marks external ones', () => {
    const html = renderBody('[a](/pdf/merge-pdf) and [b](https://example.com)');
    expect(html).toContain('href="/pdf/merge-pdf"');
    expect(html).toMatch(/href="https:\/\/example\.com" rel="noopener noreferrer" target="_blank"/);
  });
  it('no generated guide, post or legal page contains active content', () => {
    const c = readJson<{ guides: { html: string }[]; posts: { html: string }[]; legal: { html: string }[] }>('.generated/content.json');
    for (const d of [...c.guides, ...c.posts, ...c.legal]) expect(d.html).not.toMatch(/<script|onerror=|onload=|javascript:/i);
  });
});

describe('Trusted Types default policy: HTML', () => {
  const { rules } = loadTrustedTypesPolicy();
  it.each(['<b>x</b>', '', ...PAYLOADS])('refuses every raw HTML string: %s', p => expect(() => rules.createHTML(p)).toThrow(/Blocked/));
  it('never allows script text', () => expect(() => rules.createScript('alert(1)')).toThrow());
});

// The app's only HTML writer (core/trusted-html.ts): DOMPurify with a fixed allow-list, returning TrustedHTML.
describe('trustedHtml (the one HTML writer)', () => {
  const dom = windowWithPurify();
  const g = globalThis as unknown as { window?: unknown };
  const saved = g.window;
  beforeAll(() => { g.window = dom.window; });
  afterAll(() => { g.window = saved; });
  const both = ['content', 'markdown'] as const;
  it.each(both.flatMap(k => PAYLOADS.map(p => [k, p] as const)))('%s profile neutralises %s', (k, p) => {
    expect(bad(String(trustedHtml(p, k)))).toBe(false);
  });
  it.each(both.flatMap(k => [
    '<div style="color:red;background-image:url(https://evil.example/a)">x</div>',
    '<div style="width:expression(alert(1))">x</div>',
    '<style>@import "https://evil.example/a.css"; .a{color:red}</style><p class="a">x</p>',
  ].map(p => [k, p] as const)))('%s profile drops all inline CSS: %s', (k, p) => {
    expect(String(trustedHtml(p, k))).not.toMatch(/style|url\s*\(|expression\s*\(|@import/i);
  });
  it('keeps what guides and Markdown previews need, without prefixing ids twice', () => {
    expect(String(trustedHtml('<h2 id="faq">Q</h2><a href="https://example.com" rel="noopener noreferrer" target="_blank">x</a><table><tr><td colspan="2">1</td></tr></table>', 'content')))
      .toBe('<h2 id="faq">Q</h2><a href="https://example.com" rel="noopener noreferrer" target="_blank">x</a><table><tbody><tr><td colspan="2">1</td></tr></tbody></table>');
    expect(String(trustedHtml('<h2 id="user-content-a">A</h2><a href="#user-content-a">a</a><input type="checkbox" disabled="" checked=""><img src="data:image/png;base64,AA" alt="p">', 'markdown')))
      .toBe('<h2 id="user-content-a">A</h2><a href="#user-content-a">a</a><input type="checkbox" disabled="" checked=""><img src="data:image/png;base64,AA" alt="p">');
  });
  it('writes nothing if DOMPurify is missing (fails closed)', () => {
    g.window = {};
    try { expect(trustedHtml('<b>x</b>', 'content')).toBe(''); } finally { g.window = dom.window; }
  });
  it('returns the cleaned string unchanged on the server', () => {
    g.window = undefined;
    try { expect(trustedHtml('<b>x</b>', 'content')).toBe('<b>x</b>'); } finally { g.window = dom.window; }
  });
});
