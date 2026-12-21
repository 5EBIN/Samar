// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text. Nothing in this file looks at layouts; it only writes files.
//
// Website maker export (group 11, part 6F): the built site as files. Pages keep their pictures inside the HTML while
// all pictures together are at most 2 MB; past that, pictures move to images/ beside the pages. A site with one page
// and inline pictures is a single HTML file; otherwise a zip. The zip is the same bytes for the same input (fixed
// entry dates, fixed order, fixed compression), so two exports of one brief can be compared byte for byte.
// Exports never carry the preview's drop targets (data-slot).
import { zipSync, type Zippable } from 'fflate';
import { mapTree, OPTION_SLOT, stripSlots, swapPictures, type SlotPic } from './slots';
import { csvCell, toCsv, tokens, type Page } from './gen';
import { htmlReadme } from './hosting';
import { applyCsv, type Options } from './landing';
import { FORMULA_START, parseCsv } from '@/lib/csv';
import { MAX_ITEMS, ProductIn, siteDoc, siteFiles, type Built, type BuiltPage } from './site';
import { IMG_SRC, type Child, type VNode } from './vdom';

/** Pictures stay inside the pages up to this many bytes in all (part 6F). */
export const INLINE_MAX = 2 * 1024 * 1024;
/** Every zip entry gets this date, in local time so the DOS date fields are the same in every time zone. */
const ENTRY_DATE = () => new Date(2000, 0, 1, 0, 0, 0);
const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const enc = new TextEncoder();

type Pic = { src: string; name: string; bytes: Uint8Array };
const b64 = (s: string): Uint8Array => {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};
/** A data: picture's bytes and file extension, or null for anything else. */
export function decodePic(src: string): { bytes: Uint8Array; ext: string } | null {
  if (!IMG_SRC.test(src)) return null;
  const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(src);
  const ext = m ? EXT[m[1]!] : undefined;
  return m && ext ? { bytes: b64(m[2]!), ext } : null;
}

export { mapTree, OPTION_SLOT, stripSlots, type SlotPic } from './slots';
/** The site with the user's dropped pictures in place of the artwork or photo in those boxes (slots.ts swapPictures). */
export function withPictures(b: Built, over: Readonly<Record<string, SlotPic>>): Built {
  if (!Object.keys(over).some(k => OPTION_SLOT.test(k))) return b;
  return { ...b, pages: b.pages.map(pg => ({ ...pg, page: { ...pg.page, tree: swapPictures(pg.page.tree, over, b.content.name) } })) };
}

/** Every picture in the site, in page order then document order, named by its slot when it has one. */
export function sitePictures(b: Built): Pic[] {
  const seen = new Map<string, Pic>(), names = new Set<string>();
  let n = 0;
  const visit = (x: Child) => {
    mapTree(x, v => {
      const src = v.tag === 'img' && typeof v.attrs.src === 'string' ? v.attrs.src : null;
      if (!src || seen.has(src)) return v;
      const d = decodePic(src);
      if (!d) return v;
      const slot = typeof v.attrs['data-slot'] === 'string' ? v.attrs['data-slot'] : null;
      let base = slot ?? `img-${++n}`;
      while (names.has(`${base}.${d.ext}`)) base = `img-${++n}`;
      names.add(`${base}.${d.ext}`);
      seen.set(src, { src, name: `images/${base}.${d.ext}`, bytes: d.bytes });
      return v;
    });
  };
  for (const pg of b.pages) visit(pg.page.tree);
  return [...seen.values()];
}

export type PackOpts = { fontFaces?: string; inlineMax?: number; /** Licence notices for NOTICE.txt (zip only). */ notices?: string[] };
/** NOTICE.txt: the third-party licences of what an export carries (fonts, icons; React or Vue in theirs). */
export const noticeText = (notices: readonly string[]) => 'Third-party material in this project\n\n' + notices.join('\n\n' + '-'.repeat(60) + '\n\n') + '\n';
export type Packed = { kind: 'html' | 'zip'; name: string; bytes: Uint8Array; files: string[]; picturesBytes: number; inline: boolean };

/** One page as HTML, with pictures inline or pointing at images/. */
function pageHtml(b: Built, pg: BuiltPage, pics: Pic[] | null, fontFaces: string): string {
  const by = new Map((pics ?? []).map(p0 => [p0.src, p0.name]));
  const tree = mapTree(stripSlots(pg.page.tree), v => (pics && v.tag === 'img' && typeof v.attrs.src === 'string' && by.has(v.attrs.src) ? { ...v, attrs: { ...v.attrs, src: by.get(v.attrs.src)! } } : v)) as VNode;
  return siteDoc(b, { ...pg, page: { ...pg.page, tree } }, fontFaces);
}

/** The products as CSV (part 6F): one row per product, with the picture's file name as the site export names it. */
export function productsCsv(b: Built): string {
  const pics = new Map(sitePictures(b).map(p0 => [p0.src, p0.name]));
  const rows = [['name', 'price', 'note', 'tag', 'order', 'image']];
  // A picture that no page shows (the grid needs one for every product) keeps the name it would have.
  b.content.items.forEach((x, i) => {
    const d = x.img ? decodePic(x.img.src) : null;
    rows.push([x.name, x.price, x.note, x.tag ?? '', x.order ?? '', x.img ? pics.get(x.img.src) ?? (d ? `images/item-${i + 1}.${d.ext}` : '') : '']);
  });
  return rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** The whole site as files: the pages, robots.txt (and sitemap.xml with the site's address), pictures when they do
 * not fit inline, and a licence note for what the user made. */
export function siteEntries(b: Built, o: PackOpts = {}): { files: [string, Uint8Array][]; inline: boolean; picturesBytes: number } {
  const pics = sitePictures(b), total = pics.reduce((s, p0) => s + p0.bytes.length, 0);
  const inline = total <= (o.inlineMax ?? INLINE_MAX);
  const files: [string, Uint8Array][] = b.pages.map(pg => [`${pg.slug}.html`, enc.encode(pageHtml(b, pg, inline ? null : pics, o.fontFaces ?? ''))]);
  for (const [k, v] of Object.entries(siteFiles(b))) files.push([k, enc.encode(v)]);
  if (!inline) for (const p0 of pics) files.push([p0.name, p0.bytes]);
  files.push(['LICENSE.txt', enc.encode(OUTPUT_LICENCE)]);
  return { files, inline, picturesBytes: total };
}

/** Pages are written as made; pictures are already compressed, so they are stored. */
export function zipFiles(files: [string, Uint8Array][]): Uint8Array {
  const z: Zippable = {};
  for (const [name, bytes] of [...files].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) {
    z[name] = [bytes, { level: name.startsWith('images/') ? 0 : 9, mtime: ENTRY_DATE() }];
  }
  return zipSync(z, { level: 9, mtime: ENTRY_DATE() });
}

/** The site as one download: a single HTML file for a one-page site with its pictures inline, else a zip. */
export function packSite(b: Built, base: string, o: PackOpts = {}): Packed {
  const { files, inline, picturesBytes } = siteEntries(b, o);
  if (b.pages.length === 1 && inline) {
    const [, bytes] = files[0]!;
    return { kind: 'html', name: `${base}.html`, bytes, files: [`${base}.html`], picturesBytes, inline };
  }
  // Part 3: every zip says how to put the site online and carries the words as content.csv, to load back in later.
  const all: typeof files = [...files, ['README.md', new TextEncoder().encode(htmlReadme(b.content.name, b.pages.map(p => ({ slug: p.slug, title: p.meta.title })), !!o.notices?.length))], ['content.csv', new TextEncoder().encode('\uFEFF' + toCsv(b.content))],
    ...(o.notices?.length ? [['NOTICE.txt', new TextEncoder().encode(noticeText(o.notices))] as [string, Uint8Array]] : [])];
  return { kind: 'zip', name: `${base}-site.zip`, bytes: zipFiles(all), files: all.map(f => f[0]).sort(), picturesBytes, inline };
}

/** What the user made is theirs (part 6I): the generated output is CC0 1.0. */
export const OUTPUT_LICENCE = `This website was made with Samar's Website maker.

The pages, styles and code that the Website maker generated are dedicated to the public domain under
CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/). You may use, change and share them
for any purpose, without asking and without credit. Samar's own source code is under the GNU AGPL-3.0;
as an additional permission under its section 7, that licence does not cover the files Samar generates for you.

Your own text, photos and logos stay yours. You need the rights to anything you add.
`;

/** Reads the products CSV back (part 6F round trip). Pictures cannot travel in a CSV: a row keeps the picture of the
 * current product with the same name, else none. Formula guards that productsCsv added are taken off again. */
export function readProductsCsv(text: string, current: readonly ProductIn[]): { products: ProductIn[]; skipped: number } {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  const head = (rows[0] ?? []).map(x => x.trim().toLowerCase());
  const col = (k: string) => head.indexOf(k);
  if (col('name') < 0) throw new Error('The CSV needs a "name" column (export the products CSV to see the layout).');
  const un = (t: string) => (t.startsWith("'") && /^[=+\-@\t\r]/.test(t.slice(1)) ? t.slice(1) : t);
  const cell = (r: string[], k: string) => (col(k) >= 0 ? un((r[col(k)] ?? '').trim()) : '');
  const pics = new Map(current.filter(x => x.img).map(x => [x.name.trim().toLowerCase(), x.img]));
  const products: ProductIn[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    if (r.every(x => !x.trim())) continue;
    const name = cell(r, 'name');
    const cand = { name: name.slice(0, 80), price: cell(r, 'price').slice(0, 40), note: cell(r, 'note').slice(0, 300), tag: cell(r, 'tag').slice(0, 30), order: cell(r, 'order'), img: pics.get(name.toLowerCase()) ?? null };
    const ok = ProductIn.safeParse(cand);
    if (ok.success && products.length < MAX_ITEMS) products.push(ok.data); else skipped++;
  }
  return { products, skipped };
}

/** The content CSV back into the Website maker (round 12 part 3: edit content.csv, load it, export, replace the files).
 * The brief's fields are read as the landing page generator reads them (applyCsv); its "item N" rows become the products,
 * and a product keeps its picture, tag and order link when its name matches one already there. Rows for stats, quotes,
 * plans, questions and logos are landing-page rows the Website maker has no place for: they are counted, not read. */
export function readContentCsv(text: string, o: Options, current: readonly ProductIn[]): { opts: Options; products: ProductIn[] | null; ignored: number; skipped: number } {
  const { opts, extra } = applyCsv(o, text);
  if (!extra.name && !extra.tag && !extra.sub && !extra.feats.length && !extra.brief) throw new Error('This is not a content CSV: it has no brand, hero or feature rows (export the content CSV to see the layout).');
  opts.items = o.items; // the Website maker's products come from the rows below, not from the brief's text box
  const un = (t: string) => (t.startsWith("'") && FORMULA_START.test(t.slice(1)) ? t.slice(1) : t);
  const items: Record<string, string>[] = [];
  for (const r of parseCsv(text.replace(/^\uFEFF/, ''))) {
    const m = (r[0] ?? '').trim().toLowerCase().match(/^item (\d+)$/);
    if (!m || r.length < 3) continue;
    const i = +m[1]! - 1;
    if (i >= 0 && i < 50) (items[i] ??= {})[r[1]!.trim().toLowerCase()] = un((r[2] ?? '').trim());
  }
  const old = new Map(current.map(x => [x.name.trim().toLowerCase(), x]));
  let products: ProductIn[] | null = null, skipped = 0;
  if (items.some(Boolean)) {
    products = [];
    for (const x of items.filter(Boolean)) {
      const name = (x.name ?? '').slice(0, 80), was = old.get(name.trim().toLowerCase());
      const ok = ProductIn.safeParse({ name, price: (x.price ?? '').slice(0, 40), note: (x.note ?? '').slice(0, 300), tag: was?.tag ?? '', order: was?.order ?? '', img: was?.img ?? null });
      if (ok.success && products.length < MAX_ITEMS) products.push(ok.data); else skipped++;
    }
  }
  const ignored = extra.stats.length + extra.quotes.length + extra.plans.length + extra.faqs.length + extra.logos.length;
  return { opts, products, ignored, skipped };
}

/** The design as a Tailwind CSS theme (part 6F tokens): colours, fonts, radius and type sizes from the same tokens as
 * the JSON and CSS variable exports. Tailwind v4 reads it as CSS (`@import "tailwindcss"; @import "./theme.css";`). */
export function tailwindTheme(p: Page): string {
  const k = tokens(p);
  const font = (s: string) => s.replace(/[;{}]/g, '');
  return `/* Website maker design tokens as a Tailwind CSS v4 theme. Generated output, CC0 1.0. */\n@theme {\n`
    + Object.entries(k.color).map(([n, v]) => `  --color-${n}: ${v};`).join('\n')
    + `\n  --font-heading: ${font(k.font.heading)};\n  --font-body: ${font(k.font.body)};\n  --radius-base: ${k.radius.basePx}px;\n`
    + k.type.sizesPx.map((s, i) => `  --text-step-${i}: ${s}px;`).join('\n') + '\n}\n';
}
