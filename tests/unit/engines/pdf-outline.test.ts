// Bookmarks kept by merge, extract and organize (round 12 part 7, from the Part 4 table: the outline was lost).
// Sources are built by hand here (not with writeOutline) and outputs are read back with pdf.js, a second reader.
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfLib } from '@/engines/pdf-lib';
import { readOutline } from '@/engines/pdf-lib/outline';

type Item = { title: string; dest?: unknown; action?: Record<string, unknown>; open?: boolean; kids?: Item[] };

/** A PDF of n pages with an outline written directly as dictionaries. dest: page number (explicit array), '/Name' (from
 *  the /Dests dictionary) or '(name)' (from the /Names /Dests name tree, pages 4 and 5 named "four" and "five"). */
async function source(n: number, items: Item[]): Promise<ArrayBuffer> {
  const d = await PDFDocument.create(), ctx = d.context;
  for (let i = 0; i < n; i++) d.addPage([200, 200]);
  const page = (k: number) => d.getPage(k).ref;
  if (n >= 6) d.catalog.set(PDFName.of('Dests'), ctx.obj({ Two: [page(1), PDFName.of('Fit')] }));
  if (n >= 6) d.catalog.set(PDFName.of('Names'), ctx.obj({ Dests: ctx.obj({ Names: [PDFString.of('five'), ctx.obj([page(4), PDFName.of('XYZ'), 0, 150, 0]), PDFString.of('four'), ctx.obj({ D: [page(3), PDFName.of('Fit')] })] }) }));
  const level = (list: Item[], parent: PDFRef): [PDFRef, PDFRef, number] => {
    const refs = list.map(() => ctx.nextRef());
    let shown = list.length;
    list.forEach((it, i) => {
      const o = ctx.obj({}) as PDFDict;
      o.set(PDFName.of('Title'), PDFHexString.fromText(it.title)); o.set(PDFName.of('Parent'), parent);
      if (i) o.set(PDFName.of('Prev'), refs[i - 1]!);
      if (i < list.length - 1) o.set(PDFName.of('Next'), refs[i + 1]!);
      if (typeof it.dest === 'number') o.set(PDFName.of('Dest'), ctx.obj([page(it.dest), PDFName.of('XYZ'), 10, 190, 0]));
      else if (typeof it.dest === 'string' && it.dest.startsWith('/')) o.set(PDFName.of('Dest'), PDFName.of(it.dest.slice(1)));
      else if (typeof it.dest === 'string') o.set(PDFName.of('Dest'), PDFString.of(it.dest.slice(1, -1)));
      if (it.action) o.set(PDFName.of('A'), ctx.obj(it.action as never));
      if (it.kids?.length) {
        const [f, l, c] = level(it.kids, refs[i]!);
        o.set(PDFName.of('First'), f); o.set(PDFName.of('Last'), l); o.set(PDFName.of('Count'), PDFNumber.of(it.open === false ? -c : c));
        if (it.open !== false) shown += c;
      }
      ctx.assign(refs[i]!, o);
    });
    return [refs[0]!, refs.at(-1)!, shown];
  };
  const root = ctx.nextRef(), [f, l, c] = level(items, root);
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: f, Last: l, Count: c }));
  d.catalog.set(PDFName.of('Outlines'), root);
  const b = await d.save();
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/** The outline as pdf.js reads it: "title→page" (1-based page, or the URL), children indented. */
async function marks(bytes: Uint8Array): Promise<string[]> {
  const task = getDocument({ data: bytes.slice() }), doc = await task.promise;
  const out: string[] = [];
  const walk = async (list: { title: string; dest: unknown; url?: string | null; unsafeUrl?: string; items: unknown[] }[] | null, depth: number) => {
    for (const x of list ?? []) {
      let to = x.url ?? x.unsafeUrl ?? '';
      if (x.dest) { const dest = (typeof x.dest === 'string' ? await doc.getDestination(x.dest) : x.dest) as [{ num: number; gen: number }]; to = String((await doc.getPageIndex(dest[0])) + 1); }
      out.push(`${'  '.repeat(depth)}${x.title}→${to}`);
      await walk(x.items as never, depth + 1);
    }
  };
  await walk(await doc.getOutline() as never, 0);
  await task.destroy();
  return out;
}

const BOOK: Item[] = [
  { title: 'Cover', dest: 0 },
  { title: 'Part one', dest: '/Two', kids: [{ title: 'Chapter A', dest: 2 }, { title: 'Chapter B', dest: '(four)', kids: [{ title: 'Deep', dest: '(five)' }] }] },
  { title: 'Part two (closed)', open: false, kids: [{ title: 'Chapter C', dest: 5 }] },
  { title: 'Website', action: { S: 'URI', URI: PDFString.of('https://example.org/a\\(b\\)') } },
  { title: 'Script', action: { S: 'JavaScript', JS: PDFString.of('app.alert(1)') } },
  { title: 'Ünïcode ✓', dest: 1 },
];
const BOOK_MARKS = ['Cover→1', 'Part one→2', '  Chapter A→3', '  Chapter B→4', '    Deep→5', 'Part two (closed)→', '  Chapter C→6', 'Website→https://example.org/a(b)', 'Ünïcode ✓→2'];

describe('PDF bookmarks', () => {
  it('reads explicit, named, name-tree and GoTo destinations and web links; other actions keep the title only', async () => {
    const pdf = await source(6, BOOK);
    const tree = readOutline(await PDFDocument.load(pdf));
    const flat = (l: typeof tree): string[] => l.flatMap(m => [`${m.title}:${m.uri ?? m.page}`, ...flat(m.kids)]);
    expect(flat(tree)).toEqual(['Cover:0', 'Part one:1', 'Chapter A:2', 'Chapter B:3', 'Deep:4', 'Part two (closed):null', 'Chapter C:5', 'Website:https://example.org/a(b)', 'Script:null', 'Ünïcode ✓:1']);
    expect(tree[2]!.open).toBe(false);
    expect(tree[0]!.view).toEqual(['XYZ', 10, 190, 0]);
  });

  it('merge keeps each file\'s bookmarks, moved to where its pages land', async () => {
    const a = await source(3, [{ title: 'A1', dest: 0 }, { title: 'A3', dest: 2 }]), b = await source(6, BOOK), none = await source(2, []);
    const out = await pdfLib.run({ op: 'merge', pdfs: [a, none, b] }, {} as never);
    expect(out.pageCount).toBe(11);
    const shift = BOOK_MARKS.map(s => s.replace(/→(\d+)$/, (_, n) => `→${Number(n) + 5}`));
    expect(await marks(out.bytes!)).toEqual(['A1→1', 'A3→3', ...shift]);
  });

  it('merge adds no outline when no file has one', async () => {
    const out = await pdfLib.run({ op: 'merge', pdfs: [await source(2, []), await source(1, [])] }, {} as never);
    expect((await PDFDocument.load(out.bytes!)).catalog.get(PDFName.of('Outlines'))).toBeUndefined();
  });

  it('extract keeps bookmarks to kept pages, and a parent whose children are kept', async () => {
    const out = await pdfLib.run({ op: 'extract', pdf: await source(6, BOOK), pages: [4, 0, 2] }, {} as never);
    // Kept pages 5, 1, 3 become 1, 2, 3. "Part one" (page 2, left out) stays as a heading for its kept children.
    expect(await marks(out.bytes!)).toEqual(['Cover→2', 'Part one→', '  Chapter A→3', '  Chapter B→', '    Deep→1', 'Website→https://example.org/a(b)']);
  });

  it('organize follows the new order, the first copy of a repeated page, and sheets of 2 or 4', async () => {
    const pdf = await source(6, BOOK);
    const order = [6, 5, 4, 3, 2, 1, 6].map(n => ({ n, rot: 90 }));
    const one = await pdfLib.run({ op: 'organize', pdf, pages: order, perSheet: 1 }, {} as never);
    expect(await marks(one.bytes!)).toEqual(['Cover→6', 'Part one→5', '  Chapter A→4', '  Chapter B→3', '    Deep→2', 'Part two (closed)→', '  Chapter C→1', 'Website→https://example.org/a(b)', 'Ünïcode ✓→5']);
    const four = await pdfLib.run({ op: 'organize', pdf, pages: order, perSheet: 4 }, {} as never);
    expect(four.pageCount).toBe(2);
    expect(await marks(four.bytes!)).toEqual(['Cover→2', 'Part one→2', '  Chapter A→1', '  Chapter B→1', '    Deep→1', 'Part two (closed)→', '  Chapter C→1', 'Website→https://example.org/a(b)', 'Ünïcode ✓→2']);
  });

  it('keeps open and closed state, and stops on an outline that loops', async () => {
    const out = await pdfLib.run({ op: 'merge', pdfs: [await source(6, BOOK)] }, {} as never);
    const tree = readOutline(await PDFDocument.load(out.bytes!));
    expect(tree.map(m => m.open)).toEqual([false, true, false, false, false]);
    // A loop: the last item's /Next points back to the first.
    const d = await PDFDocument.load(await source(3, [{ title: 'x', dest: 0 }, { title: 'y', dest: 1 }]));
    const root = d.catalog.lookup(PDFName.of('Outlines'), PDFDict);
    d.context.lookup(root.get(PDFName.of('Last')) as PDFRef, PDFDict).set(PDFName.of('Next'), root.get(PDFName.of('First'))!);
    expect(readOutline(d).map(m => m.title)).toEqual(['x', 'y']);
  });
});
