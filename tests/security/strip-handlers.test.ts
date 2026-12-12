// Inline event handlers are taken out of HTML text before any parser in the page builds it (lib/strip-handlers.ts).
// The oracle is jsdom, which parses with the HTML standard's tokenizer and tree builder (parse5), scripting off, as
// DOMParser does inside DOMPurify: after stripping, no element anywhere in the parsed document may carry an on* attribute.
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { stripHandlers } from '@/lib/strip-handlers';

function handlersIn(html: string): string[] {
  const win = new JSDOM(html).window;
  const { document } = win;
  const found: string[] = [];
  const walk = (root: ParentNode) => {
    for (const el of root.querySelectorAll('*')) {
      for (const a of el.attributes) if (a.name.toLowerCase().startsWith('on')) found.push(`${el.localName}[${a.name}]`);
      if ((el as HTMLTemplateElement).content) walk((el as HTMLTemplateElement).content);
    }
  };
  walk(document);
  win.close();
  return found;
}

describe('stripHandlers', () => {
  it.each([
    ['<img src=x onerror="alert(1)">', '<img src=x  >'],
    ['<b onclick=x>hi</b>', '<b  >hi</b>'],
    ["<svg onload='x'></svg>", '<svg  ></svg>'],
    ['<img/onerror=x>', '<img/ >'],
    ['<p ONMOUSEOVER=1 title="a onerror=b">t</p>', null],
  ])('removes the handlers in %j', (input, exact) => {
    const r = stripHandlers(input);
    if (exact !== null) expect(r.html).toBe(exact);
    expect(handlersIn(r.html)).toEqual([]);
    expect(r.removed).toBeGreaterThan(0);
  });
  it('leaves HTML without handlers unchanged, including text that only mentions them', () => {
    for (const s of ['<p>Use onerror= in docs</p>', '<code>&lt;img onerror=x&gt;</code>', '<a href="https://example.com/?on=1">on</a>', '<table><tr><td>one</td></tr></table>', '<a href="#" =onfocus=1>x</a>']) {
      expect(stripHandlers(s)).toEqual({ html: s, removed: 0 });
    }
  });
  it('finds handlers that comments, raw text, quotes and SVG would hide from a naive reader', () => {
    for (const s of [
      '<!-- <a title=" --><img onerror=x>" -->',
      '<style>/*<!--*/</style><img onerror=x>-->',
      '<title><a title="</title><img onerror=x>">',
      '<svg><style><img onerror=x></style></svg>',
      '<math><mtext><table><mglyph><style><img onerror=x></style>',
      '<svg><![CDATA[</svg><img onerror=x>]]></svg>',
      '<textarea></textarea ><img onerror=x>',
      '<script><!--<script></script><img onerror=x>--></script>',
      '<img title="a>b" onerror=x>',
      '<noscript><p title="</noscript><img onerror=x>"></noscript>',
      '<template><img onerror=x></template>',
      '<select><img onerror=x></select>',
      '<img src="x"onerror=y>',
      '<img\nonerror\n=\n"x">',
    ]) expect(handlersIn(stripHandlers(s).html), s).toEqual([]);
  });
  it('random tag soup: no handler survives in what a standards parser builds (1,500 cases)', () => {
    const parts = ['<', '>', '"', "'", '=', '/', ' ', '\n', 'x', '<!--', '-->', '--!>', '<!-->', '<svg>', '</svg>', '<math>', '</math>',
      '<style>', '</style>', '<script>', '</script>', '<textarea>', '</textarea>', '<title>', '</title>', '<xmp>', '<iframe>',
      '<noscript>', '</noscript>', '<template>', '</template>', '<plaintext>', '<![CDATA[', ']]>', '<!x', '<?', '</', '<img', '<b', '<a',
      '<p>', '<table>', '<select>', '<foreignObject>', '<mtext>', '<desc>', 'onerror=x', 'onclick="y"', "onload='z'", 'ONFOCUS=1',
      '=onblur=2', 'title="', "title='", 'src=x'];
    let seed = 20261212;
    const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
    const failures: string[] = [];
    for (let t = 0; t < 1500; t++) {
      let s = '';
      for (let i = 0, len = 3 + rnd(25); i < len; i++) s += parts[rnd(parts.length)];
      const left = handlersIn(stripHandlers(s).html);
      if (left.length) failures.push(JSON.stringify(s) + ' -> ' + left.join(','));
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);
});
