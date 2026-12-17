// The PDF and .pptx printers (plan §9). Both place text from the text-layout engine's own line breaks, as the preview
// does, so the exports match what the user saw. Output is byte-identical when made twice: fixed dates, sorted zip
// entries. PptxGenJS loads only when a .pptx is asked for; pdf-lib and fontkit only when a PDF is.
import { loadPdf, loadPptx, strToU8, unzipSync, zipSync, type Zippable } from '@/engines/slide-export/libs';
import type { FaceId } from '@/engines/text-layout/layout';
import { H, textLines, W, type DeckLayout, type Item, type TextItem } from './deck';
import { shapePath } from './art';
import { faceFiles, FILE_NAME, fontFaceCss, fontLicences, type FaceFiles } from './fonts';

export type Fetcher = (url: string) => Promise<Uint8Array>;
export type ExportOpts = { title: string; pictures?: Record<number, string>; get?: Fetcher };

const PT = 0.75; // 1280 px → 960 pt (13.333 in)
const FIXED_DATE = new Date(Date.UTC(2000, 0, 1));
const facesUsed = (d: DeckLayout) => [...new Set(d.slides.flatMap(s => s.items.flatMap(i => (i.kind === 'text' ? [i.face, ...(i.marker === 'number' ? [`${i.face.split('/')[0]}/700` as FaceId] : [])] : []))))].sort();
const hex = (c: string) => c.replace('#', '').toUpperCase();
const rgb01 = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) as [number, number, number];

export const LICENSE_TXT = `The slides in this file were made with Localkit from your own outline. Localkit claims no rights in them:
to the extent Localkit's contribution could be protected, it is dedicated to the public domain under CC0 1.0
(https://creativecommons.org/publicdomain/zero/1.0/). Your words and pictures remain yours.
The fonts are under the SIL Open Font License 1.1; see NOTICE.txt.
`;
const notice = async (families: string[], get?: Fetcher) => `Fonts used in these slides (SIL Open Font License 1.1). Install the files in fonts/ so the slides look as designed.\nThey cover Latin letters; for other accents, install the full families from their publishers. Their licence texts follow.\n\n${await fontLicences(families, get)}\n`;

/** A data: URL's bytes and type, for pictures (PNG or JPEG only; the page converts other types on drop). */
function dataUrl(u: string): { type: 'png' | 'jpeg'; bytes: Uint8Array } | null {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(u);
  if (!m) return null;
  const s = atob(m[2]!), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return { type: m[1] as 'png' | 'jpeg', bytes: b };
}

// ---------- PDF ----------
export async function toPdf(d: DeckLayout, o: ExportOpts): Promise<Uint8Array> {
  const [{ PDFDocument, rgb, setCharacterSpacing }, { default: fontkit }] = await loadPdf();
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  pdf.setTitle(o.title || 'Slides'); pdf.setCreator('Localkit'); pdf.setProducer('Localkit');
  pdf.setCreationDate(FIXED_DATE); pdf.setModificationDate(FIXED_DATE);
  const fonts = new Map<string, { font: Awaited<ReturnType<typeof pdf.embedFont>>; chars: Set<number> }[]>();
  for (const face of facesUsed(d)) {
    const ff: FaceFiles = await faceFiles(face, o.get);
    fonts.set(face, await Promise.all(ff.subsets.map(async s => {
      const font = await pdf.embedFont(s.sfnt, { subset: true });
      return { font, chars: new Set(font.getCharacterSet()) };
    })));
  }
  const H_PT = H * PT;
  const runs = (face: string, text: string) => {
    const list = fonts.get(face)!, out: { font: (typeof list)[number]['font']; text: string }[] = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0)!, f = (list.find(x => x.chars.has(cp)) ?? list[0]!).font;
      const t = list.some(x => x.chars.has(cp)) ? ch : '?';
      const last = out.at(-1);
      if (last && last.font === f) last.text += t; else out.push({ font: f, text: t });
    }
    return out;
  };
  const drawText = (page: ReturnType<typeof pdf.addPage>, face: string, text: string, x: number, baseline: number, size: number, colour: string, track = 0) => {
    let cx = x * PT;
    const tc = track * size * PT; // letter spacing after every character, as the layout engine and browsers count it
    if (tc) page.pushOperators(setCharacterSpacing(tc));
    for (const r of runs(face, text)) {
      page.drawText(r.text, { x: cx, y: H_PT - baseline * PT, size: size * PT, font: r.font, color: rgb(...rgb01(colour)) });
      cx += r.font.widthOfTextAtSize(r.text, size * PT) + tc * [...r.text].length;
    }
    if (tc) page.pushOperators(setCharacterSpacing(0));
  };
  for (const s of d.slides) {
    const page = pdf.addPage([W * PT, H_PT]);
    page.drawRectangle({ x: 0, y: 0, width: W * PT, height: H_PT, color: rgb(...rgb01(s.bg)) });
    for (const i of s.items) await drawItemPdf(i);
    async function drawItemPdf(i: Item) {
      const box = (x: number, y: number, w: number, h: number) => ({ x: x * PT, y: H_PT - (y + h) * PT, width: w * PT, height: h * PT });
      switch (i.kind) {
        case 'rect': page.drawRectangle({ ...box(i.x, i.y, i.w, i.h), color: rgb(...rgb01(i.fill)), opacity: i.opacity ?? 1 }); break;
        case 'ellipse': page.drawEllipse({ x: (i.x + i.w / 2) * PT, y: H_PT - (i.y + i.h / 2) * PT, xScale: (i.w / 2) * PT, yScale: (i.h / 2) * PT, color: rgb(...rgb01(i.fill)), opacity: i.opacity ?? 1 }); break;
        case 'art':
          for (const sh of i.shapes) page.drawSvgPath(shapePath(sh), { x: 0, y: H_PT, scale: PT, ...(sh.fill
            ? { color: rgb(...rgb01(sh.fill)), opacity: sh.opacity ?? 1 }
            : { borderColor: rgb(...rgb01(sh.stroke!)), borderWidth: (sh.strokeWidth ?? 1) * PT, borderOpacity: sh.opacity ?? 1 }) });
          break;
        case 'line': page.drawLine({ start: { x: i.x1 * PT, y: H_PT - i.y1 * PT }, end: { x: i.x2 * PT, y: H_PT - i.y2 * PT }, thickness: i.width * PT, color: rgb(...rgb01(i.colour)) }); break;
        case 'picture': {
          const pic = o.pictures?.[s.index] ? dataUrl(o.pictures[s.index]!) : null;
          if (!pic) { page.drawRectangle({ ...box(i.x, i.y, i.w, i.h), color: rgb(...rgb01(i.fill)) }); break; }
          const img = pic.type === 'png' ? await pdf.embedPng(pic.bytes) : await pdf.embedJpg(pic.bytes);
          page.drawImage(img, box(i.x, i.y, i.w, i.h));
          break;
        }
        case 'text': {
          const acc = d.palette.acc;
          for (const l of textLines(i)) {
            if (i.marker && l.first) {
              if (i.marker === 'bullet') page.drawCircle({ x: (i.x + 10) * PT, y: H_PT - (l.y - i.size * 0.33) * PT, size: Math.max(4, i.size * 0.18) * PT, color: rgb(...rgb01(acc)) });
              else drawText(page, `${i.face.split('/')[0]}/700`, `${(i.start ?? 1) + l.para}.`, i.x, l.y, i.size, acc);
            }
            drawText(page, i.face, l.text, l.x, l.y, i.size, i.colour, i.track ?? 0);
          }
        }
      }
    }
  }
  return pdf.save({ useObjectStreams: false });
}

// ---------- .pptx ----------
/** A zip with fixed dates and sorted entries, so the same input gives the same bytes. */
function fixedZip(files: Record<string, Uint8Array>, level: 0 | 6 = 6): Uint8Array {
  const z: Zippable = {};
  for (const k of Object.keys(files).sort()) z[k] = [files[k]!, { mtime: FIXED_DATE, level }];
  return zipSync(z);
}

/** The .pptx alone (deterministic). */
export async function toPptx(d: DeckLayout, o: ExportOpts): Promise<Uint8Array> {
  const { default: PptxGenJS } = await loadPptx();
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  p.title = o.title || 'Slides'; p.author = ''; p.company = ''; p.subject = '';
  const fam = (face: string) => face.split('/')[0]!;
  const bold = (face: string) => Number(face.split('/')[1]) >= 600;
  const IN = 1 / 96; // px → inches
  for (const s of d.slides) {
    const sl = p.addSlide();
    sl.background = { color: hex(s.bg) };
    for (const i of s.items) {
      switch (i.kind) {
        case 'rect': case 'ellipse':
          sl.addShape(i.kind === 'ellipse' ? p.ShapeType.ellipse : i.radius ? p.ShapeType.roundRect : p.ShapeType.rect, {
            x: i.x * IN, y: i.y * IN, w: i.w * IN, h: i.h * IN, fill: { color: hex(i.fill), transparency: Math.round((1 - (i.opacity ?? 1)) * 100) },
            line: { type: 'none' }, ...(i.kind === 'rect' && i.radius ? { rectRadius: Math.min(i.radius / Math.min(i.w, i.h), 0.5) } : {}) });
          break;
        case 'line':
          sl.addShape(p.ShapeType.line, { x: Math.min(i.x1, i.x2) * IN, y: Math.min(i.y1, i.y2) * IN, w: Math.abs(i.x2 - i.x1) * IN, h: Math.abs(i.y2 - i.y1) * IN,
            line: { color: hex(i.colour), width: i.width * PT } });
          break;
        case 'picture': {
          const u = o.pictures?.[s.index];
          if (u && dataUrl(u)) sl.addImage({ data: u, x: i.x * IN, y: i.y * IN, w: i.w * IN, h: i.h * IN });
          else sl.addShape(p.ShapeType.rect, { x: i.x * IN, y: i.y * IN, w: i.w * IN, h: i.h * IN, fill: { color: hex(i.fill) }, line: { type: 'none' } });
          break;
        }
        case 'art':
          for (const sh of i.shapes) sl.addShape('custGeom' as Parameters<typeof sl.addShape>[0], {
            x: i.x * IN, y: i.y * IN, w: i.w * IN, h: i.h * IN,
            points: sh.rings.flatMap(r => [...r.map(([x, y], k) => ({ x: (x - i.x) * IN, y: (y - i.y) * IN, ...(k === 0 ? { moveTo: true } : {}) })), ...(sh.fill ? [{ close: true as const }] : [])]),
            ...(sh.fill ? { fill: { color: hex(sh.fill), transparency: Math.round((1 - (sh.opacity ?? 1)) * 100) }, line: { type: 'none' as const } }
              : { line: { color: hex(sh.stroke!), width: (sh.strokeWidth ?? 1) * PT, transparency: Math.round((1 - (sh.opacity ?? 1)) * 100) } }) });
          break;
        case 'text': addText(i); break;
      }
    }
    if (s.notes.length) sl.addNotes(s.notes.join('\n'));
    function addText(t: TextItem) {
      const lines = textLines(t), acc = d.palette.acc;
      if (t.marker) for (const l of lines.filter(l => l.first)) {
        if (t.marker === 'bullet') { const r = Math.max(4, t.size * 0.18); sl.addShape(p.ShapeType.ellipse, { x: (t.x + 10 - r) * IN, y: (l.y - t.size * 0.33 - r) * IN, w: 2 * r * IN, h: 2 * r * IN, fill: { color: hex(acc) }, line: { type: 'none' } }); }
        else sl.addText(`${(t.start ?? 1) + l.para}.`, { x: t.x * IN, y: (l.y - t.size * t.lineHeight * 0.8) * IN, w: (t.indent ?? 52) * IN, h: t.size * t.lineHeight * IN, fontFace: fam(t.face), bold: true, fontSize: t.size * PT, color: hex(acc), margin: 0, valign: 'top' });
      }
      // One paragraph per outline paragraph; the engine's line breaks become soft breaks, so PowerPoint does not rewrap.
      const runs = t.paras.flatMap((para, pi) => para.map((l, li) => ({ text: l.text, options: { softBreakBefore: li > 0, breakLine: li === para.length - 1 && pi < t.paras.length - 1, paraSpaceAfter: t.gap * PT } })));
      sl.addText(runs, { x: (t.x + (t.indent ?? 0)) * IN, y: t.y * IN, w: (t.w - (t.indent ?? 0)) * IN * 1.04, h: t.h * IN, fontFace: fam(t.face), bold: bold(t.face),
        fontSize: t.size * PT, color: hex(t.colour), align: t.align === 'center' ? 'center' : 'left', valign: 'top', margin: 0, lineSpacing: t.size * t.lineHeight * PT, wrap: false, fit: 'none', ...(t.track ? { charSpacing: t.track * t.size * PT } : {}) });
    }
  }
  const raw = (await p.write({ outputType: 'uint8array', compression: true })) as Uint8Array;
  const files = unzipSync(raw);
  const core = files['docProps/core.xml'];
  if (core) files['docProps/core.xml'] = strToU8(new TextDecoder().decode(core).replace(/(<dcterms:(?:created|modified)[^>]*>)[^<]*</g, '$12000-01-01T00:00:00Z<'));
  // [Content_Types].xml must come first in an OOXML package.
  const ct = files['[Content_Types].xml']!;
  delete files['[Content_Types].xml'];
  const z: Zippable = { '[Content_Types].xml': [ct, { mtime: FIXED_DATE, level: 6 }] };
  for (const k of Object.keys(files).sort()) z[k] = [files[k]!, { mtime: FIXED_DATE, level: 6 }];
  return zipSync(z);
}

/** The .pptx download: the deck, the fonts as installable TTF files, LICENSE.txt and NOTICE.txt, in one zip. */
export async function toPptxZip(d: DeckLayout, o: ExportOpts, base: string): Promise<Uint8Array> {
  const pptx = await toPptx(d, o);
  const faces = facesUsed(d), files: Record<string, Uint8Array> = { [`${base}.pptx`]: pptx, 'LICENSE.txt': strToU8(LICENSE_TXT) };
  // Only the Latin file of each face: two files with the same font name would replace each other when installed.
  for (const f of faces) { const s = (await faceFiles(f, o.get)).subsets[0]!; files[`fonts/${FILE_NAME(f, s.subset)}`] = s.sfnt; }
  files['NOTICE.txt'] = strToU8(await notice(faces.map(f => f.split('/')[0]!), o.get));
  return fixedZip(files);
}

export { facesUsed, fontFaceCss };
