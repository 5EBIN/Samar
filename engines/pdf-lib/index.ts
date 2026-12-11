// pdf-lib adapter: the only file that imports pdf-lib.
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { checkAbort, EngineError, type Engine } from '../types';

export type PdfLibInput =
  | { op: 'count'; pdf: ArrayBuffer }
  | { op: 'info'; pdf: ArrayBuffer }
  | { op: 'merge'; pdfs: ArrayBuffer[] }
  | { op: 'extract'; pdf: ArrayBuffer; pages: number[] }
  | { op: 'sample'; title: string; pages: number; hue: [number, number, number] }
  | { op: 'clean'; pdf: ArrayBuffer }
  | { op: 'compose'; pages: ImagePage[] }
  | { op: 'organize'; pdf: ArrayBuffer; pages: { n: number; rot: number }[]; perSheet: 1 | 2 | 4 }
  | { op: 'stamp'; pdf: ArrayBuffer; page: number; png: ArrayBuffer; box: Box };
export type Box = { x: number; y: number; width: number; height: number };
/** One output page of size [w, h] points with one image drawn in box. */
export type ImagePage = { size: [number, number]; image: ArrayBuffer; kind: 'jpg' | 'png'; box: Box };
export type PdfLibOutput = { bytes?: Uint8Array; pageCount: number; sizes?: [number, number][] };

const MAX_PAGES = 5000;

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
        const out = await PDFDocument.create();
        for (let i = 0; i < input.pdfs.length; i++) {
          checkAbort(signal);
          const d = await open(input.pdfs[i]!);
          (await out.copyPages(d, d.getPageIndices())).forEach(p => out.addPage(p));
          if (out.getPageCount() > MAX_PAGES) throw new EngineError(`More than ${MAX_PAGES} pages.`);
          progress?.((i + 1) / input.pdfs.length);
        }
        return { bytes: await out.save(), pageCount: out.getPageCount() };
      }
      case 'extract': {
        const src = await open(input.pdf);
        const n = src.getPageCount();
        if (!input.pages.length || input.pages.some(p => !Number.isInteger(p) || p < 0 || p >= n)) throw new EngineError('Choose pages that are in the file.');
        const out = await PDFDocument.create();
        (await out.copyPages(src, input.pages)).forEach(p => out.addPage(p));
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
        return { bytes: await out.save(), pageCount: out.getPageCount() };
      }
      case 'stamp': {
        const d = await open(input.pdf);
        if (!Number.isInteger(input.page) || input.page < 1 || input.page > d.getPageCount()) throw new EngineError('Choose a page that is in the file.');
        const img = await d.embedPng(input.png);
        d.getPage(input.page - 1).drawImage(img, input.box);
        return { bytes: await d.save(), pageCount: d.getPageCount() };
      }
      default: throw new EngineError('Unknown operation');
    }
  },
};
