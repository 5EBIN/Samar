// A small, strict-enough XML reader for the files inside .xlsx workbooks. It builds a plain tree of elements, never
// resolves entities other than the five predefined ones and numeric references, and ignores DOCTYPE, comments and
// processing instructions, so a hostile file cannot expand entities or reach the network. Works in a worker and in Node.
export type XNode = { name: string; attrs: Record<string, string>; kids: XNode[]; text: string };

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return ENT[e] ?? m;
  });
}
/** Strips the namespace prefix: "x:row" and "row" are the same element here. */
const local = (n: string) => n.slice(n.indexOf(':') + 1);

export function parseXml(src: string, maxNodes = 5_000_000): XNode {
  const root: XNode = { name: '#root', attrs: {}, kids: [], text: '' };
  const stack: XNode[] = [root];
  let i = 0, nodes = 0;
  const tagRe = /<\/?([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
  const attrRe = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) { top.text += unescapeXml(src.slice(i)); break; }
    if (lt > i) top.text += unescapeXml(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); i = e < 0 ? src.length : e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt + 9); top.text += src.slice(lt + 9, e < 0 ? src.length : e); i = e < 0 ? src.length : e + 3; continue; }
    if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (src.startsWith('<!', lt)) { const e = src.indexOf('>', lt + 2); i = e < 0 ? src.length : e + 1; continue; } // DOCTYPE: skipped, never expanded
    tagRe.lastIndex = lt;
    const m = tagRe.exec(src);
    if (!m) throw new Error('This file is damaged (bad XML).');
    i = tagRe.lastIndex;
    if (src[lt + 1] === '/') {
      const name = local(m[1]!);
      while (stack.length > 1 && stack[stack.length - 1]!.name !== name) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (++nodes > maxNodes) throw new Error('This file has more cells than this tool can open.');
    const attrs: Record<string, string> = {};
    for (const a of (m[2] ?? '').matchAll(attrRe)) attrs[a[1]!] = unescapeXml(a[2] ?? a[3] ?? '');
    const el: XNode = { name: local(m[1]!), attrs, kids: [], text: '' };
    top.kids.push(el);
    if (!m[3]) stack.push(el);
  }
  return root;
}

/** Every descendant element with this (local) name, in document order. */
export function all(n: XNode, name: string, out: XNode[] = []): XNode[] {
  for (const k of n.kids) { if (k.name === name) out.push(k); all(k, name, out); }
  return out;
}
export const first = (n: XNode, name: string): XNode | undefined => all(n, name)[0];
/** The text of an element and everything inside it. */
export const textOf = (n: XNode): string => n.text + n.kids.map(textOf).join('');
