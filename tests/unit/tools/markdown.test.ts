// @vitest-environment jsdom
import createDOMPurify from 'dompurify';
import { beforeAll, describe, expect, it } from 'vitest';
import { marked, MAX_CHARS } from '@/engines/marked';
import { dompurify } from '@/engines/dompurify';
import { htmlDocument, markdown, SAMPLE, toHtml } from '@/tools/markdown/tool';
import { fakeCtx, inFile, nodeCtx } from '../../helpers-tools';

// The page loads one self-hosted DOMPurify before anything else; the engine uses that instance.
beforeAll(() => { (globalThis as { DOMPurify?: unknown }).DOMPurify = createDOMPurify(window); });
const conv = (md: string) => toHtml(nodeCtx, md);

describe('Markdown to HTML', () => {
  it('converts the sample: headings, list, table, quote and code', async () => {
    const r = await conv(SAMPLE);
    expect(r.html).toContain('<h1>Release notes</h1>');
    expect(r.html).toContain('<strong>PDF compressor</strong>');
    expect(r.html).toContain('<td>5–20%</td>');
    expect(r.html).toContain('<blockquote>');
    expect(r.html).toContain('<code class="language-js">');
    expect(r.removed).toBe(0);
  });
  it('removes scripts, handlers, javascript: links, forms, styles and frames', async () => {
    const r = await conv('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) [b](JaVaScRiPt:alert(2))\n\n'
      + '<form action="https://evil.example"><input name=p></form><iframe src="https://evil.example"></iframe>\n\n<p style="color:red" onclick="x()">hi</p>\n\n<svg><script>1</script></svg>\n\n<style>body{}</style>');
    expect(r.html).not.toMatch(/<script|onerror|onclick|javascript:|<form|<iframe|<svg|<style|style=|<input/i);
    expect(r.html).toContain('<p>hi</p>');
    expect(r.removed).toBeGreaterThan(5);
  });
  it('keeps safe links and makes web links open safely; drops odd schemes', async () => {
    const r = await conv('[web](https://example.com) [mail](mailto:a@example.com) [rel](docs/a.md) [jump](#intro) [data](data:text/html,x) [vb](vbscript:x)');
    expect(r.html).toContain('<a href="https://example.com" rel="noopener noreferrer" target="_blank">web</a>');
    expect(r.html).toContain('href="mailto:a@example.com"');
    expect(r.html).toContain('href="docs/a.md"');
    expect(r.html).toContain('href="#user-content-intro"');
    expect(r.html).not.toMatch(/data:text|vbscript/);
  });
  it('prefixes ids so a document cannot shadow the page', async () => {
    const r = await conv('<h2 id="q">Search</h2><a name="x">n</a>');
    expect(r.html).toContain('id="user-content-q"');
    expect(r.html).not.toMatch(/id="q"/);
  });
  it('keeps task-list boxes as disabled checkboxes and images with safe sources', async () => {
    const r = await conv('- [x] done\n- [ ] todo\n\n![logo](logo.png) ![bad](javascript:x) ![px](data:image/png;base64,iVBOR)');
    expect((r.html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? []).every(t => t.includes('disabled'))).toBe(true);
    expect(r.html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(r.html).toContain('src="logo.png"');
    expect(r.html).toContain('src="data:image/png;base64,iVBOR"');
    expect(r.html).not.toContain('javascript:');
  });
  it('refuses unknown operations and oversized input; fails plainly without the cleaner', async () => {
    await expect(marked.run({ op: 'x' } as never, {})).rejects.toThrow('Unknown operation');
    await expect(marked.run({ op: 'parse', text: 'a'.repeat(MAX_CHARS + 1) }, {})).rejects.toThrow('too long');
    const keep = (globalThis as { DOMPurify?: unknown }).DOMPurify;
    delete (globalThis as { DOMPurify?: unknown }).DOMPurify;
    try { await expect(dompurify.run({ op: 'markdown', html: '<p>x</p>' }, {})).rejects.toThrow('HTML cleaner'); }
    finally { (globalThis as { DOMPurify?: unknown }).DOMPurify = keep; }
  });
  it('saves a standalone page that can run no script', async () => {
    const doc = htmlDocument('<p>x</p>', 'A <b> title');
    expect(doc).toMatch(/^<!doctype html>/);
    expect(doc).toContain(`default-src 'none'`);
    expect(doc).toContain('<title>A &lt;b&gt; title</title>');
    expect(doc).not.toContain('<script');
  });
  it('pipeline: a .md file or pasted text becomes document.html; warns when it cleaned', async () => {
    const r = await markdown.pipeline(fakeCtx({}), [inFile('notes.md', new TextEncoder().encode('# Hi'), 'text/markdown')], {});
    expect(r.files[0]!.name).toBe('document.html');
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toContain('<h1>Hi</h1>');
    expect(r.kind).toBe('ok');
    const w = await markdown.pipeline(fakeCtx({}), [], { text: 'x <script>1</script>' });
    expect(w.kind).toBe('warn');
    await expect(markdown.pipeline(fakeCtx({}), [], { text: '  ' })).rejects.toThrow('Paste some Markdown');
    await expect(markdown.pipeline(fakeCtx({}), [inFile('a.exe', new Uint8Array(1), 'application/x-msdownload')], {})).rejects.toThrow('not a supported');
  });
});
