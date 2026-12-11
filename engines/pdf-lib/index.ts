// pdf-lib adapter: the only file that imports pdf-lib.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { checkAbort, EngineError, type Engine } from '../types';

export type PdfLibInput =
  | { op: 'count'; pdf: ArrayBuffer }
  | { op: 'merge'; pdfs: ArrayBuffer[] }
  | { op: 'extract'; pdf: ArrayBuffer; pages: number[] }
  | { op: 'sample'; title: string; pages: number; hue: [number, number, number] };
export type PdfLibOutput = { bytes?: Uint8Array; pageCount: number };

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
      default: throw new EngineError('Unknown operation');
    }
  },
};
