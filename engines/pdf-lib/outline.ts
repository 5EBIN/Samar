// Bookmarks (the PDF outline) for merge, extract and organize. pdf-lib copies pages but not the outline, so these
// read the source's outline as a tree of { title, page } and write it again pointing at the output's pages.
// Written for this project. Destinations may be explicit arrays, names (/Dests dictionary or the /Names /Dests name
// tree) or GoTo actions; each is turned into an explicit [page /XYZ left top zoom] or [page /Fit] in the output.
// Bookmarks that open a web or mail address (URI actions) are kept as such; other actions are dropped.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRef, PDFString, type PDFDocument, type PDFObject } from 'pdf-lib';

/** One bookmark: its title, the 0-based page it opens (null if none or not found), how it shows that page, and its children. */
export type Mark = { title: string; page: number | null; view: (string | number | null)[]; open: boolean; kids: Mark[]; /** A web or mail link instead of a page. */ uri?: string };

const MAX_MARKS = 20000;
const N = (k: string) => PDFName.of(k);

function text(o: PDFObject | undefined): string {
  return o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '';
}

/** A name-tree lookup (/Names /Dests): /Names holds [key value key value …], /Kids holds subtrees. */
function nameTree(doc: PDFDocument, node: PDFDict | undefined, key: string, seen = new Set<PDFDict>()): PDFObject | undefined {
  if (!node || seen.has(node)) return undefined;
  seen.add(node);
  const names = node.lookupMaybe(N('Names'), PDFArray);
  if (names) for (let i = 0; i + 1 < names.size(); i += 2) if (text(names.lookup(i)) === key) return names.lookup(i + 1);
  const kids = node.lookupMaybe(N('Kids'), PDFArray);
  if (kids) for (let i = 0; i < kids.size(); i++) {
    const r = nameTree(doc, kids.lookupMaybe(i, PDFDict), key, seen);
    if (r) return r;
  }
  return undefined;
}

function resolveDest(doc: PDFDocument, d: PDFObject | undefined): PDFArray | undefined {
  d = d instanceof PDFRef ? doc.context.lookup(d) : d;
  if (d instanceof PDFArray) return d;
  if (d instanceof PDFDict) return resolveDest(doc, d.get(N('D'))); // a named destination may be a dictionary with /D
  let found: PDFObject | undefined;
  if (d instanceof PDFName) found = doc.catalog.lookupMaybe(N('Dests'), PDFDict)?.get(d);
  else if (d instanceof PDFString || d instanceof PDFHexString) {
    found = nameTree(doc, doc.catalog.lookupMaybe(N('Names'), PDFDict)?.lookupMaybe(N('Dests'), PDFDict), d.decodeText());
    found ??= doc.catalog.lookupMaybe(N('Dests'), PDFDict)?.get(N(d.decodeText()));
  }
  if (!found) return undefined;
  found = found instanceof PDFRef ? doc.context.lookup(found) : found;
  if (found instanceof PDFArray) return found;
  if (found instanceof PDFDict) { const inner = found.get(N('D')); const a = inner instanceof PDFRef ? doc.context.lookup(inner) : inner; return a instanceof PDFArray ? a : undefined; }
  return undefined;
}

/** The source's bookmarks, or [] when it has none. Loops and very long outlines are cut off rather than followed. */
export function readOutline(doc: PDFDocument): Mark[] {
  const root = doc.catalog.lookupMaybe(N('Outlines'), PDFDict);
  if (!root) return [];
  const pageIndex = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
  const seen = new Set<PDFDict>();
  let count = 0;
  const list = (first: PDFDict | undefined): Mark[] => {
    const out: Mark[] = [];
    for (let it = first; it && !seen.has(it) && count < MAX_MARKS; it = it.lookupMaybe(N('Next'), PDFDict)) {
      seen.add(it); count++;
      let dest = it.get(N('Dest'));
      const act = it.lookupMaybe(N('A'), PDFDict);
      if (!dest && act && act.get(N('S')) === N('GoTo')) dest = act.get(N('D'));
      const arr = resolveDest(doc, dest);
      let page: number | null = null;
      const view: Mark['view'] = [];
      if (arr && arr.size() > 0) {
        const p = arr.get(0);
        if (p instanceof PDFRef) page = pageIndex.get(p.toString()) ?? null;
        else if (p instanceof PDFNumber && Number.isInteger(p.asNumber())) page = p.asNumber() >= 0 && p.asNumber() < pageIndex.size ? p.asNumber() : null;
        for (let i = 1; i < arr.size() && i < 6; i++) {
          const v = arr.lookup(i);
          view.push(v instanceof PDFName ? v.decodeText() : v instanceof PDFNumber ? v.asNumber() : null);
        }
      }
      const cnt = it.lookupMaybe(N('Count'), PDFNumber)?.asNumber() ?? 0;
      const uriObj = act && act.get(N('S')) === N('URI') ? act.lookup(N('URI')) : undefined;
      const uri = text(uriObj);
      const mark: Mark = { title: text(it.lookup(N('Title'))), page, view, open: cnt > 0, kids: list(it.lookupMaybe(N('First'), PDFDict)) };
      if (page === null && /^(https?:|mailto:)/i.test(uri)) mark.uri = uri; // only web and mail links are carried over
      out.push(mark);
    }
    return out;
  };
  return list(root.lookupMaybe(N('First'), PDFDict));
}

/** Moves each bookmark to its page's place in the output (map returns null for a page that was left out). A bookmark
 *  whose page is gone is kept, without a destination, only when some of its children are kept; web links are kept. */
export function remapOutline(marks: Mark[], map: (page: number) => number | null): Mark[] {
  const out: Mark[] = [];
  for (const m of marks) {
    const page = m.page === null ? null : map(m.page);
    const kids = remapOutline(m.kids, map);
    if (page !== null || m.uri || kids.length) out.push({ ...m, page, kids });
  }
  return out;
}

const visible = (m: Mark): number => m.kids.length + m.kids.reduce((n, k) => n + (k.open ? visible(k) : 0), 0);

function viewObj(view: Mark['view']): PDFObject[] {
  const kind = typeof view[0] === 'string' ? view[0] : 'Fit';
  const nums = { XYZ: 3, FitH: 1, FitV: 1, FitR: 4, FitBH: 1, FitBV: 1, Fit: 0, FitB: 0 }[kind];
  if (nums === undefined) return [N('Fit')];
  const rest = view.slice(1, 1 + nums).map(v => (typeof v === 'number' && Number.isFinite(v) ? PDFNumber.of(v) : PDFNull));
  while (rest.length < nums) rest.push(PDFNull);
  return [N(kind), ...rest];
}

/** Writes marks as the output's outline (replacing any it has). Does nothing for an empty list. */
export function writeOutline(doc: PDFDocument, marks: Mark[]): void {
  if (!marks.length) return;
  const ctx = doc.context, pages = doc.getPages();
  const level = (list: Mark[], parent: PDFRef): [PDFRef, PDFRef] => {
    const refs = list.map(() => ctx.nextRef());
    list.forEach((m, i) => {
      const d = ctx.obj({}) as PDFDict;
      d.set(N('Title'), PDFHexString.fromText(m.title));
      d.set(N('Parent'), parent);
      if (i > 0) d.set(N('Prev'), refs[i - 1]!);
      if (i < list.length - 1) d.set(N('Next'), refs[i + 1]!);
      if (m.page !== null && pages[m.page]) d.set(N('Dest'), ctx.obj([pages[m.page]!.ref, ...viewObj(m.view)]));
      else if (m.uri) d.set(N('A'), ctx.obj({ S: 'URI', URI: PDFString.of(m.uri.replace(/[\\()]/g, '\\$&')) }));
      if (m.kids.length) {
        const [first, last] = level(m.kids, refs[i]!);
        d.set(N('First'), first); d.set(N('Last'), last);
        d.set(N('Count'), PDFNumber.of(m.open ? visible(m) : -visible(m)));
      }
      ctx.assign(refs[i]!, d);
    });
    return [refs[0]!, refs.at(-1)!];
  };
  const rootRef = ctx.nextRef();
  const [first, last] = level(marks, rootRef);
  const root = ctx.obj({}) as PDFDict;
  root.set(N('Type'), N('Outlines'));
  root.set(N('First'), first); root.set(N('Last'), last);
  root.set(N('Count'), PDFNumber.of(marks.length + marks.reduce((n, m) => n + (m.open ? visible(m) : 0), 0)));
  ctx.assign(rootRef, root);
  doc.catalog.set(N('Outlines'), rootRef);
}
