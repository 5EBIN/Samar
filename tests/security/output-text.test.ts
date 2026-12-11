// Security test 6 (M1 part): content HTML is sanitised at build, and every HTML write in the legacy tools goes through
// the Trusted Types default policy, which runs DOMPurify. Per-tool "renders as text" tests come with each port (M2/M3).
import { describe, expect, it } from 'vitest';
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
// The legacy tools draw SVG, so the runtime policy may keep <svg>; it must still drop every event-handler attribute,
// every script and javascript: URL, and every outside fetch (2026-12-11, docs/DECISIONS.md).
const badAtRuntime = (html: string) => /\son[a-z]+\s*=|<script|javascript:|<iframe|<form|<object|<embed|evil\.example/i.test(html);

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
  const dom = windowWithPurify();
  const { rules } = loadTrustedTypesPolicy({ DOMPurify: (dom.window as unknown as { DOMPurify: unknown }).DOMPurify });
  it.each(PAYLOADS)('sanitises %s', p => expect(badAtRuntime(rules.createHTML(p))).toBe(false));
  it.each([
    '<div style="color:red;background-image:url(https://evil.example/a)">x</div>',
    '<div style="width:expression(alert(1))">x</div>',
    '<div style="behavior:url(x.htc)">x</div>',
    '<style>@import "https://evil.example/a.css"; .a{color:red;background:url(https://evil.example/b)}</style><p class="a">x</p>',
  ])('removes CSS that can fetch or run code: %s', p => {
    const out = rules.createHTML(p);
    expect(out).not.toMatch(/url\s*\(|expression\s*\(|@import|[^\w-]behavior\s*:/i);
  });
  it('keeps harmless CSS', () => {
    const out = rules.createHTML('<div style="color:red;scroll-behavior:smooth">x</div><style>.a{color:blue}</style>');
    expect(out).toContain('color:red');
    expect(out).toContain('scroll-behavior:smooth');
    expect(out).toContain('.a{color:blue}');
  });
  it('drops form, object and embed', () => {
    const out = rules.createHTML('<form action="/x"><input></form><object data="/x"></object><embed src="/x">');
    expect(out).not.toMatch(/<form|<object|<embed/i);
  });
  it('keeps the markup the tools need', () => {
    const html = rules.createHTML('<div class="msg err">x</div><canvas id="c"></canvas><a download="a.csv" href="blob:https://localkit.test/1">get</a><mark>m</mark>');
    expect(html).toContain('class="msg err"');
    expect(html).toContain('<canvas id="c">');
    expect(html).toContain('download="a.csv"');
    expect(html).toContain('href="blob:https://localkit.test/1"');
  });
  it('writes nothing if DOMPurify is missing (fails closed)', () => {
    const { rules: r } = loadTrustedTypesPolicy({});
    expect(r.createHTML('<b>x</b>')).toBe('');
  });
  it('never allows script text', () => expect(() => rules.createScript('alert(1)')).toThrow());
});
