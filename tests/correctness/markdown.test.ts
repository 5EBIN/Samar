// @vitest-environment jsdom
// Part 5: Markdown to HTML against hand-written expected outputs (DOMPurify needs a DOM, so this file runs in jsdom).
import createDOMPurify from 'dompurify';
import { beforeAll, describe, expect, it } from 'vitest';
import { nodeCtx } from '../helpers-tools';
import { recorder } from './record';

const rec = recorder('markdown');
/** CommonMark examples marked passed on the first run (2026-12-16); see DECISIONS.md. */
const FLOOR = 606;
beforeAll(() => { (globalThis as { DOMPurify?: unknown }).DOMPurify = createDOMPurify(window); });

describe('Markdown to HTML', () => {
  it('turns common Markdown into the expected HTML (hand-written expected outputs) and removes script', async () => {
    const { toHtml } = await import('@/tools/markdown/tool');
    const CASES: [string, string][] = [
      ['# Title', '<h1>Title</h1>'],
      ['Some **bold** and *italic* and `code`.', '<p>Some <strong>bold</strong> and <em>italic</em> and <code>code</code>.</p>'],
      ['- a\n- b', '<ul>\n<li>a</li>\n<li>b</li>\n</ul>'],
      ['1. one\n2. two', '<ol>\n<li>one</li>\n<li>two</li>\n</ol>'],
      ['[site](https://example.com)', '<p><a href="https://example.com" rel="noopener noreferrer" target="_blank">site</a></p>'],
      ['| a | b |\n|---|---|\n| 1 | 2 |', '<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody><tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</tbody></table>'],
      ['```\nx < y\n```', '<pre><code>x &lt; y\n</code></pre>'],
      ['> quote', '<blockquote>\n<p>quote</p>\n</blockquote>'],
      ['<script>alert(1)</script>ok', 'ok'],
      ['[x](javascript:alert(1))', '<p><a>x</a></p>'],
      ['<img src=x onerror=alert(1)>', '<img src="x">'],
    ];
    const bad: string[] = [];
    for (const [md, want] of CASES) {
      const { html } = await toHtml(nodeCtx, md);
      if (html.trim() !== want) bad.push(`${JSON.stringify(md)} → ${JSON.stringify(html.trim())}`);
    }
    console.log(bad.join('\n'));
    rec({ tool: 'Markdown to HTML', check: 'headings, emphasis, lists, links, tables, code, quotes vs hand-written expected HTML; script, javascript: links and event handlers removed', inputs: CASES.length, pass: CASES.length - bad.length, fail: bad.length, example: bad.slice(0, 2).join('; ') || undefined, note: 'Not run against the full CommonMark spec suite (not available offline here).' });
    expect(bad).toEqual([]);
  });
  // Sebin, round 13 answer 4: the CommonMark spec examples, from the pinned devDependency commonmark-spec 0.31.2
  // (CC-BY-SA-4.0 test data: read here at test time only, never imported by app code or copied into the build).
  // Checks marked's own output, before the cleaner (which rewrites links and removes raw HTML on purpose). In the spec
  // text a tab is written as →. The floor is the first run's count, so a parser change that loses examples fails.
  it('passes the CommonMark 0.31.2 spec examples it passed on 2026-12-16 (marked, before the cleaner)', async () => {
    const spec = (await import('commonmark-spec')).default as { tests: { markdown: string; html: string; section: string; number: number }[] };
    const tab = (s: string) => s.replace(/→/g, '\t');
    const by = new Map<string, { n: number; pass: number }>();
    const failed: number[] = [];
    let strict = 0;
    // Like the spec's own normalizer: compare parsed HTML, so <hr /> and <hr>, attribute order and the whitespace
    // between block tags do not count; text and structure must match.
    const norm = (h: string) => { const t = document.createElement('template'); t.innerHTML = h; return t.innerHTML.replace(/>\s+</g, '><').trim(); };
    for (const t of spec.tests) {
      const { html } = await nodeCtx.run('marked', { op: 'parse', text: tab(t.markdown) }) as { html: string };
      if (html.trim() === tab(t.html).trim()) strict++;
      const ok = norm(html) === norm(tab(t.html));
      const s = by.get(t.section) ?? { n: 0, pass: 0 };
      s.n++; if (ok) s.pass++; else failed.push(t.number);
      by.set(t.section, s);
    }
    const pass = spec.tests.length - failed.length;
    const table = [...by].map(([k, v]) => `${k}: ${v.pass}/${v.n}`).join('\n');
    console.log(`CommonMark 0.31.2: ${pass}/${spec.tests.length} after normalising (${strict} byte-for-byte)\n${table}\nfailing: ${failed.join(' ')}`);
    rec({ tool: 'Markdown to HTML', check: `CommonMark 0.31.2 spec examples, marked before the cleaner: ${pass}/${spec.tests.length} after normalising the HTML, ${strict} byte-for-byte`, inputs: spec.tests.length, pass, fail: failed.length, example: failed.length ? `failing examples: ${failed.slice(0, 12).join(', ')}…` : undefined, note: 'Spec text from the pinned devDependency commonmark-spec (CC-BY-SA-4.0), read at test time only.' });
    expect(spec.tests).toHaveLength(652);
    expect(pass).toBeGreaterThanOrEqual(FLOOR);
  });
});
