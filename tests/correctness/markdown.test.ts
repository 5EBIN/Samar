// @vitest-environment jsdom
// Part 5: Markdown to HTML against hand-written expected outputs (DOMPurify needs a DOM, so this file runs in jsdom).
import createDOMPurify from 'dompurify';
import { beforeAll, describe, expect, it } from 'vitest';
import { nodeCtx } from '../helpers-tools';
import { recorder } from './record';

const rec = recorder('markdown');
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
});
