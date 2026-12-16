// pdf-lib adapter: the only file that imports pdf-lib.
import { PDFDocument, PDFName, StandardFonts, degrees, rgb, type PDFFont } from 'pdf-lib';
import { checkAbort, EngineError, type Engine } from '../types';
import { listImages, replaceImage, type ImageItem } from './images';
import { readOutline, remapOutline, writeOutline, type Mark } from './outline';

export type PdfLibInput =
  | { op: 'count'; pdf: ArrayBuffer }
  | { op: 'info'; pdf: ArrayBuffer }
  | { op: 'merge'; pdfs: ArrayBuffer[] }
  | { op: 'extract'; pdf: ArrayBuffer; pages: number[] }
  | { op: 'sample'; title: string; pages: number; hue: [number, number, number] }
  | { op: 'clean'; pdf: ArrayBuffer }
  /** The images that can be downsampled (engines/pdf-lib/images.ts): 8-bit RGB or grey, JPEG or Flate, drawn by page content. */
  | { op: 'images'; pdf: ArrayBuffer }
  /** New JPEGs in place of image streams (by id from 'images'); saved with object streams. */
  | { op: 'replace-images'; pdf: ArrayBuffer; images: { id: string; jpeg: Uint8Array; width: number; height: number; gray: boolean }[] }
  | { op: 'compose'; pages: ImagePage[] }
  | { op: 'organize'; pdf: ArrayBuffer; pages: { n: number; rot: number }[]; perSheet: 1 | 2 | 4 }
  | { op: 'stamp'; pdf: ArrayBuffer; page: number; png: ArrayBuffer; box: Box }
  | { op: 'letter' }
  | { op: 'redact'; pdf: ArrayBuffer; flat: FlatPage[]; stripMeta: boolean }
  | { op: 'portfolio'; size: [number, number]; title: string; author: string; pages: PortfolioItem[][] };

/** One image on a portfolio page: a JPEG, where it goes (points, bottom-left origin) and an optional caption. */
export type PortfolioItem = { image: ArrayBuffer; box: Box; caption?: { text: string; x: number; y: number } };
/** A page replaced by a picture of itself (already blacked out), [w, h] in points. */
export type FlatPage = { n: number; png: ArrayBuffer; size: [number, number] };
export type Box = { x: number; y: number; width: number; height: number };
/** One output page of size [w, h] points with one image drawn in box. */
export type ImagePage = { size: [number, number]; image: ArrayBuffer; kind: 'jpg' | 'png'; box: Box };
export type PdfLibOutput = { bytes?: Uint8Array; pageCount: number; images?: ImageItem[]; replaced?: number; sizes?: [number, number][]; /** Characters the standard fonts can't draw, left out of the text. */ dropped?: number };

const MAX_PAGES = 5000;

/** For a list of source pages (0-based) in output order: where each source page first appears, or null if it doesn't. */
function firstAt(order: number[]): (n: number) => number | null {
  const m = new Map<number, number>();
  order.forEach((n, i) => { if (!m.has(n)) m.set(n, i); });
  return n => m.get(n) ?? null;
}

/** The 14 standard PDF fonts only cover Windows-1252, so keep the characters they can draw and count the rest. */
export function drawable(font: PDFFont, text: string): { text: string; dropped: number } {
  let out = '', dropped = 0;
  for (const ch of text.replace(/\s+/g, ' ')) {
    try { font.encodeText(ch); out += ch; } catch { dropped++; }
  }
  return { text: out.trim(), dropped };
}

async function open(buf: ArrayBuffer) {
  try { return await PDFDocument.load(buf, { ignoreEncryption: true }); }
  catch { throw new EngineError('This file is not a PDF that can be read.'); }
}

export const pdfLib: Engine<PdfLibInput, PdfLibOutput> = {
  id: 'pdf-lib',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input, _opts, signal, progress) {
    switch (input.op) {
      case 'count': return { pageCount: (await open(input.pdf)).getPageCount() };
      case 'info': { const d = await open(input.pdf); return { pageCount: d.getPageCount(), sizes: d.getPages().map(p => { const s = p.getSize(); return [s.width, s.height] as [number, number]; }) }; }
      case 'merge': {
        const out = await PDFDocument.create(), marks: Mark[] = [];
        for (let i = 0; i < input.pdfs.length; i++) {
          checkAbort(signal);
          const d = await open(input.pdfs[i]!), at = out.getPageCount();
          (await out.copyPages(d, d.getPageIndices())).forEach(p => out.addPage(p));
          if (out.getPageCount() > MAX_PAGES) throw new EngineError(`More than ${MAX_PAGES} pages.`);
          marks.push(...remapOutline(readOutline(d), n => at + n)); // each file's bookmarks, in file order
          progress?.((i + 1) / input.pdfs.length);
        }
        writeOutline(out, marks);
        return { bytes: await out.save(), pageCount: out.getPageCount() };
      }
      case 'extract': {
        const src = await open(input.pdf);
        const n = src.getPageCount();
        if (!input.pages.length || input.pages.some(p => !Number.isInteger(p) || p < 0 || p >= n)) throw new EngineError('Choose pages that are in the file.');
        const out = await PDFDocument.create();
        (await out.copyPages(src, input.pages)).forEach(p => out.addPage(p));
        writeOutline(out, remapOutline(readOutline(src), firstAt(input.pages)));
        return { bytes: await out.save(), pageCount: out.getPageCount() };
      }
      case 'sample': {
        const d = await PDFDocument.create();
        const f = await d.embedFont(StandardFonts.Helvetica);
        const [r, g, b] = input.hue;
        for (let i = 1; i <= input.pages; i++) {
          const p = d.addPage([595, 842]);
          p.drawRectangle({ x: 0, y: 742, width: 595, height: 100, color: rgb(r, g, b) });
          p.drawText(`${input.title} · page ${i}`, { x: 40, y: 780, size: 26, font: f, color: rgb(1, 1, 1) });
          for (let l = 0; l < 18; l++) p.drawText(`Sample line ${l + 1}: this PDF was generated in your browser for the demo.`, { x: 40, y: 690 - l * 30, size: 12, font: f, color: rgb(0.2, 0.2, 0.25) });
        }
        return { bytes: await d.save(), pageCount: input.pages };
      }
      case 'clean': {
        const d = await open(input.pdf);
        d.setProducer(''); d.setCreator('');
        return { bytes: await d.save({ useObjectStreams: true }), pageCount: d.getPageCount() };
      }
      case 'images': {
        const d = await open(input.pdf);
        return { images: listImages(d), pageCount: d.getPageCount() };
      }
      case 'replace-images': {
        const d = await open(input.pdf);
        let replaced = 0;
        for (const im of input.images) {
          checkAbort(signal);
          if (!(im.jpeg instanceof Uint8Array) || im.jpeg[0] !== 0xff || im.jpeg[1] !== 0xd8 || !(im.width >= 1 && im.height >= 1)) throw new EngineError('An image is not a JPEG.');
          if (replaceImage(d, im.id, im.jpeg, im.width, im.height, im.gray)) replaced++;
        }
        d.setProducer(''); d.setCreator('');
        return { bytes: await d.save({ useObjectStreams: true }), pageCount: d.getPageCount(), replaced };
      }
      case 'compose': {
        if (!input.pages.length) throw new EngineError('Nothing to put in the PDF.');
        if (input.pages.length > MAX_PAGES) throw new EngineError(`More than ${MAX_PAGES} pages.`);
        const d = await PDFDocument.create();
        for (const [i, p] of input.pages.entries()) {
          checkAbort(signal);
          const img = p.kind === 'jpg' ? await d.embedJpg(p.image) : await d.embedPng(p.image);
          d.addPage(p.size).drawImage(img, p.box);
          progress?.((i + 1) / input.pages.length);
        }
        return { bytes: await d.save(), pageCount: d.getPageCount() };
      }
      case 'organize': {
        const src = await open(input.pdf);
        const N = src.getPageCount();
        if (!input.pages.length) throw new EngineError('Keep at least one page.');
        if (input.pages.some(p => !Number.isInteger(p.n) || p.n < 1 || p.n > N || p.rot % 90 !== 0)) throw new EngineError('Choose pages that are in the file.');
        const out = await PDFDocument.create();
        const norm = (a: number) => ((a % 360) + 360) % 360;
        if (input.perSheet === 1) {
          for (const p of input.pages) {
            const [cp] = await out.copyPages(src, [p.n - 1]);
            cp!.setRotation(degrees(norm(cp!.getRotation().angle + p.rot)));
            out.addPage(cp!);
          }
        } else {
          // Same layout as the demo: 2 per landscape A4 or 4 per portrait A4, each page scaled into its cell with a 12 pt margin.
          const n = input.perSheet, [W, H] = n === 2 ? [842, 595] : [595, 842], cols = 2, rows = n === 2 ? 1 : 2, cw = W / cols, ch = H / rows;
          for (let i = 0; i < input.pages.length; i += n) {
            checkAbort(signal);
            const sh = out.addPage([W, H]);
            for (let j = 0; j < n && i + j < input.pages.length; j++) {
              const p = input.pages[i + j]!, sp = src.getPage(p.n - 1);
              if (!sp.node.Contents()) continue; // a blank page has nothing to draw (pdf-lib cannot embed it); its cell stays empty
              const ep = await out.embedPage(sp);
              const rot = norm(p.rot + sp.getRotation().angle), sw = rot % 180 ? ep.height : ep.width, shh = rot % 180 ? ep.width : ep.height;
              const k = Math.min((cw - 24) / sw, (ch - 24) / shh), cx = (j % cols) * cw + cw / 2, cy = H - (Math.floor(j / cols) * ch + ch / 2), dw = ep.width * k, dh = ep.height * k;
              const off = ({ 0: [-dw / 2, -dh / 2], 90: [dh / 2, -dw / 2], 180: [dw / 2, dh / 2], 270: [-dh / 2, dw / 2] } as Record<number, [number, number]>)[rot]!;
              sh.drawPage(ep, { x: cx + off[0], y: cy + off[1], width: dw, height: dh, rotate: degrees(-rot) });
            }
          }
        }
        // Bookmarks point to the first place each page appears (its sheet when several pages share one).
        const at = firstAt(input.pages.map(p => p.n - 1));
        writeOutline(out, remapOutline(readOutline(src), n => { const k = at(n); return k === null ? null : Math.floor(k / input.perSheet); }));
        return { bytes: await out.save(), pageCount: out.getPageCount() };
      }
      case 'stamp': {
        const d = await open(input.pdf);
        if (!Number.isInteger(input.page) || input.page < 1 || input.page > d.getPageCount()) throw new EngineError('Choose a page that is in the file.');
        const img = await d.embedPng(input.png);
        d.getPage(input.page - 1).drawImage(img, input.box);
        return { bytes: await d.save(), pageCount: d.getPageCount() };
      }
      case 'letter': {
        // The demo's sample for Redact PDF: a two-page offer letter with made-up personal details.
        const d = await PDFDocument.create();
        const f = await d.embedFont(StandardFonts.Helvetica), fb = await d.embedFont(StandardFonts.HelveticaBold);
        const pages: [string, string[]][] = [
          ['Offer letter (sample)', ['Employee: Aisha Rahman', 'Email: aisha@example.com', 'Phone: +971 50 111 2233', 'Position: Frontend Engineer', 'Monthly salary: AED 18,500', 'Bank account: AE07 0000 1111 2222 3333 444', 'Start date: 1 February 2027']],
          ['Page 2 (sample)', ['Benefits: medical insurance, annual flight', 'Notice period: 30 days', 'Manager: Omar Khan', 'Contact: omar@example.com']],
        ];
        for (const [t, ls] of pages) {
          const p = d.addPage([595, 842]);
          p.drawText(t, { x: 50, y: 770, size: 22, font: fb, color: rgb(0.04, 0.07, 0.13) });
          ls.forEach((l, i) => p.drawText(l, { x: 50, y: 710 - i * 34, size: 14, font: f, color: rgb(0.15, 0.17, 0.2) }));
        }
        d.setAuthor('HR Department'); d.setTitle('Offer letter');
        return { bytes: await d.save(), pageCount: 2 };
      }
      case 'portfolio': {
        // The demo's portfolio: a cover page with the title and name, then the images laid out in cells.
        const [W, H] = input.size;
        if (!(W > 0 && H > 0 && W <= 14400 && H <= 14400)) throw new EngineError('Bad page size');
        if (input.pages.length > MAX_PAGES) throw new EngineError(`More than ${MAX_PAGES} pages.`);
        const d = await PDFDocument.create();
        d.setProducer(''); d.setCreator('');
        const fb = await d.embedFont(StandardFonts.HelveticaBold), fr = await d.embedFont(StandardFonts.Helvetica);
        let dropped = 0;
        const t = drawable(fb, input.title.slice(0, 200)), a = drawable(fr, input.author.slice(0, 200));
        dropped += t.dropped + a.dropped;
        const cover = d.addPage([W, H]), title = t.text || 'Portfolio';
        // Same size as the demo, shrunk only when a long title would run off the page.
        let size = Math.min(44, W / 18);
        while (size > 12 && fb.widthOfTextAtSize(title, size) > W - 120) size -= 1;
        cover.drawText(title, { x: 60, y: H / 2 + 10, size, font: fb, color: rgb(0.04, 0.07, 0.13) });
        if (a.text) cover.drawText(a.text, { x: 60, y: H / 2 - 30, size: 18, font: fr, color: rgb(0.28, 0.33, 0.41) });
        for (const [i, items] of input.pages.entries()) {
          checkAbort(signal);
          const pg = d.addPage([W, H]);
          for (const it of items) {
            pg.drawImage(await d.embedJpg(it.image), it.box);
            if (it.caption) {
              const c = drawable(fr, it.caption.text.slice(0, 60));
              dropped += c.dropped;
              if (c.text) pg.drawText(c.text, { x: it.caption.x, y: it.caption.y, size: 9, font: fr, color: rgb(0.28, 0.33, 0.41) });
            }
          }
          progress?.((i + 1) / input.pages.length);
        }
        return { bytes: await d.save(), pageCount: d.getPageCount(), dropped };
      }
      case 'redact': {
        // Redacted pages are rebuilt from their (blacked-out) picture; the rest are copied unchanged into a new file.
        const src = await open(input.pdf);
        const N = src.getPageCount(), flat = new Map<number, FlatPage>();
        for (const f of input.flat) {
          if (!Number.isInteger(f.n) || f.n < 1 || f.n > N || flat.has(f.n) || !(f.size[0] > 0 && f.size[1] > 0)) throw new EngineError('Choose pages that are in the file.');
          flat.set(f.n, f);
        }
        if (!flat.size) throw new EngineError('Mark at least one area to redact.');
        // A copied page can point at a redacted one (a link's destination, an annotation's /P). Copying follows such
        // pointers, so empty the redacted page objects in the source first: whatever is reached then holds no text.
        for (const n of flat.keys()) {
          const node = src.getPage(n - 1).node;
          for (const k of ['Contents', 'Resources', 'Annots', 'Thumb', 'B', 'PieceInfo', 'Metadata', 'StructParents', 'AA']) node.delete(PDFName.of(k));
        }
        // With metadata removed, pdf-lib must not stamp its own producer, creator and dates on the file either.
        const out = await PDFDocument.create({ updateMetadata: !input.stripMeta });
        for (let n = 1; n <= N; n++) {
          checkAbort(signal);
          const f = flat.get(n);
          if (f) {
            const img = await out.embedPng(f.png);
            out.addPage(f.size).drawImage(img, { x: 0, y: 0, width: f.size[0], height: f.size[1] });
          } else {
            const [cp] = await out.copyPages(src, [n - 1]);
            out.addPage(cp!);
          }
          progress?.(n / N);
        }
        if (input.stripMeta) {
          out.setTitle(''); out.setAuthor(''); out.setSubject(''); out.setKeywords([]); out.setProducer(''); out.setCreator('');
        } else {
          const t = src.getTitle(), a = src.getAuthor(), sj = src.getSubject(), kw = src.getKeywords();
          if (t) out.setTitle(t); if (a) out.setAuthor(a); if (sj) out.setSubject(sj); if (kw) out.setKeywords([kw]);
        }
        return { bytes: await out.save(), pageCount: out.getPageCount() };
      }
      default: throw new EngineError('Unknown operation');
    }
  },
};
