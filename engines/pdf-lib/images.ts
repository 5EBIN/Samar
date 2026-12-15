// Image XObjects in a PDF and how large each is drawn (group 10 part 3.3: downsample images, leave text and vectors alone).
// Our own code on pdf-lib's object model. Reads each page's content streams (and the forms they draw, up to MAX_DEPTH
// deep), follows q / Q / cm to know the current transformation, and records for every `Do` of an image the size it is
// drawn at in points. Images drawn only from places this does not read (annotations, patterns, type 3 fonts) are not
// listed, so they are never changed.
import { decodePDFRawStream, PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib';

export type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const ID: Matrix = [1, 0, 0, 1, 0, 0];
const MAX_DEPTH = 8;
/** Content streams larger than this (decoded) are not read; their images are left as they are. */
const MAX_CONTENT = 64 * 1048576;

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** Calls `op(name, operands)` for each operator in a content stream, with numbers and names as operands; strings,
 *  arrays and dictionaries count as one operand each (null), and inline image data (BI … ID … EI) is skipped. */
export function scanContent(b: Uint8Array, op: (name: string, args: (number | string | null)[]) => void) {
  let i = 0; const n = b.length; let args: (number | string | null)[] = [];
  const word = () => { const s = i; while (i < n && !WS.has(b[i]!) && !DELIM.has(b[i]!)) i++; return String.fromCharCode(...b.subarray(s, i)); };
  while (i < n) {
    const c = b[i]!;
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; } // % comment
    if (c === 40) { // (string), nested parentheses and escapes
      let depth = 0;
      for (; i < n; i++) { const d = b[i]!; if (d === 92) { i++; continue; } if (d === 40) depth++; else if (d === 41 && --depth === 0) { i++; break; } }
      args.push(null); continue;
    }
    if (c === 60 && b[i + 1] === 60) { // << dict >> (inline, as in BDC properties); nested
      let depth = 0;
      for (; i < n; i++) {
        if (b[i] === 40) { let d = 0; for (; i < n; i++) { const x = b[i]!; if (x === 92) { i++; continue; } if (x === 40) d++; else if (x === 41 && --d === 0) break; } continue; }
        if (b[i] === 60 && b[i + 1] === 60) { depth++; i++; } else if (b[i] === 62 && b[i + 1] === 62) { i++; if (--depth === 0) { i++; break; } }
      }
      args.push(null); continue;
    }
    if (c === 60) { while (i < n && b[i] !== 62) i++; i++; args.push(null); continue; } // <hex>
    if (c === 91) { // [array]: strings inside may hold brackets
      let depth = 0;
      for (; i < n; i++) {
        const d = b[i]!;
        if (d === 40) { let p = 0; for (; i < n; i++) { const x = b[i]!; if (x === 92) { i++; continue; } if (x === 40) p++; else if (x === 41 && --p === 0) break; } continue; }
        if (d === 91) depth++; else if (d === 93 && --depth === 0) { i++; break; }
      }
      args.push(null); continue;
    }
    if (c === 47) { i++; args.push('/' + word()); continue; }
    if (c === 41 || c === 62 || c === 93 || c === 123 || c === 125) { i++; continue; } // stray delimiters
    const w = word();
    if (!w) { i++; continue; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) { args.push(Number(w)); continue; }
    if (w === 'ID') {
      // Inline image data: binary up to whitespace, EI, then whitespace or the end.
      i++;
      while (i < n && !(WS.has(b[i - 1]!) && b[i] === 69 && b[i + 1] === 73 && (i + 2 >= n || WS.has(b[i + 2]!)))) i++;
      i += 2; args = []; continue;
    }
    op(w, args); args = [];
  }
}

export type Use = { ref: PDFRef; w: number; h: number };

function streamBytes(s: PDFObject | undefined): Uint8Array | null {
  if (s instanceof PDFRawStream) { try { return decodePDFRawStream(s).decode(); } catch { return null; } }
  if (s instanceof PDFStream) { try { return s.getContents(); } catch { return null; } }
  return null;
}
const num = (o: PDFObject | undefined) => (o instanceof PDFNumber ? o.asNumber() : undefined);

/** Every image drawn by the pages' content (and the forms they draw), with the size it is drawn at in points. */
export function imageUses(doc: PDFDocument): Use[] {
  const ctx = doc.context, uses: Use[] = [];
  const look = <T extends PDFObject>(o: PDFObject | undefined) => (o instanceof PDFRef ? ctx.lookup(o) : o) as T | undefined;
  const walk = (content: Uint8Array, res: PDFDict | undefined, base: Matrix, depth: number, seen: Set<string>) => {
    if (content.length > MAX_CONTENT) return;
    const xo = look<PDFDict>(res?.get(PDFName.of('XObject')));
    const stack: Matrix[] = []; let m = base;
    scanContent(content, (op, a) => {
      if (op === 'q') stack.push(m);
      else if (op === 'Q') m = stack.pop() ?? base;
      else if (op === 'cm' && a.length >= 6 && a.slice(-6).every(x => typeof x === 'number')) m = mul(a.slice(-6) as Matrix, m);
      else if (op === 'Do' && typeof a[a.length - 1] === 'string' && xo instanceof PDFDict) {
        const raw = xo.get(PDFName.of((a[a.length - 1] as string).slice(1)));
        const obj = look<PDFStream>(raw);
        if (!(obj instanceof PDFStream)) return;
        const sub = obj.dict.get(PDFName.of('Subtype'));
        if (sub === PDFName.of('Image') && raw instanceof PDFRef) {
          uses.push({ ref: raw, w: Math.hypot(m[0], m[1]), h: Math.hypot(m[2], m[3]) });
        } else if (sub === PDFName.of('Form') && depth < MAX_DEPTH) {
          const key = raw instanceof PDFRef ? raw.toString() : '';
          if (key && seen.has(key)) return;
          const mx = look<PDFArray>(obj.dict.get(PDFName.of('Matrix')));
          const fm: Matrix = mx instanceof PDFArray && mx.size() === 6 ? (mx.asArray().map(v => num(look(v)) ?? 0) as Matrix) : ID;
          const body = streamBytes(obj);
          if (!body) return;
          const fres = look<PDFDict>(obj.dict.get(PDFName.of('Resources'))) ?? res;
          walk(body, fres, mul(fm, m), depth + 1, key ? new Set([...seen, key]) : seen);
        }
      }
    });
  };
  for (const page of doc.getPages()) {
    const parts: Uint8Array[] = [];
    const c = look<PDFObject>(page.node.get(PDFName.of('Contents')));
    for (const s of c instanceof PDFArray ? c.asArray().map(x => look<PDFObject>(x)) : [c]) { const b = streamBytes(s); if (b) parts.push(b); }
    const total = parts.reduce((t, p) => t + p.length + 1, 0), all = new Uint8Array(total);
    let o = 0; for (const p of parts) { all.set(p, o); o += p.length; all[o++] = 10; }
    walk(all, page.node.Resources(), ID, 0, new Set());
  }
  return uses;
}

/** Undoes a Flate stream's predictor (PDF 32000-1 7.4.4.4) for 8-bit samples: 1 none, 2 TIFF, 10–15 PNG (a filter byte per
 *  row). Returns null for anything else, or when the parameters do not match the image, so the image is left as it is. */
export function unpredict(d: Uint8Array, p: { predictor: number; colors: number; bpc: number; columns: number }, width: number, comps: number): Uint8Array | null {
  if (p.predictor === 1) return d;
  if (p.bpc !== 8 || p.colors !== comps || p.columns !== width) return null;
  const bpp = comps, row = width * comps;
  if (p.predictor === 2) {
    const out = d.slice();
    for (let y = 0; y + row <= out.length; y += row) for (let i = bpp; i < row; i++) out[y + i] = (out[y + i]! + out[y + i - bpp]!) & 255;
    return out;
  }
  if (p.predictor < 10 || p.predictor > 15) return null;
  const rows = Math.floor(d.length / (row + 1)), out = new Uint8Array(rows * row);
  for (let y = 0; y < rows; y++) {
    const t = d[y * (row + 1)]!, src = y * (row + 1) + 1, o = y * row, up = o - row;
    for (let i = 0; i < row; i++) {
      const x = d[src + i]!, a = i >= bpp ? out[o + i - bpp]! : 0, b = y ? out[up + i]! : 0, c = y && i >= bpp ? out[up + i - bpp]! : 0;
      let v: number;
      if (t === 0) v = x; else if (t === 1) v = x + a; else if (t === 2) v = x + b; else if (t === 3) v = x + ((a + b) >> 1);
      else if (t === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else return null;
      out[o + i] = v & 255;
    }
  }
  return out;
}

/** An image this tool can shrink: 8-bit RGB or grey, JPEG (DCT) or Flate, no decode array, not a mask. */
export type ImageItem = {
  id: string; width: number; height: number; kind: 'jpeg' | 'raw'; gray: boolean;
  /** The JPEG file for kind jpeg; the decoded samples (width × height × 1 or 3) for kind raw. */
  data: Uint8Array;
  /** The stream's size in the file now, to compare with a re-encode. */
  stored: number;
  /** The largest size it is drawn at, in points (1/72 inch). */
  drawn: [number, number];
};
const MAX_IMAGE_PIXELS = 100_000_000;

/** The images worth looking at, each once, with the largest size it is drawn at. */
export function listImages(doc: PDFDocument): ImageItem[] {
  const ctx = doc.context, byRef = new Map<string, Use[]>();
  for (const u of imageUses(doc)) { const k = u.ref.toString(); byRef.set(k, [...(byRef.get(k) ?? []), u]); }
  const out: ImageItem[] = [];
  for (const [id, us] of byRef) {
    const s = ctx.lookup(us[0]!.ref);
    if (!(s instanceof PDFRawStream)) continue;
    const d = s.dict, g = (k: string) => { const v = d.get(PDFName.of(k)); return v instanceof PDFRef ? ctx.lookup(v) : v; };
    const w = num(g('Width')), h = num(g('Height')), bpc = num(g('BitsPerComponent'));
    if (!w || !h || w * h > MAX_IMAGE_PIXELS || bpc !== 8 || g('ImageMask') === PDFBool.True || g('Decode') || g('Mask') instanceof PDFArray) continue;
    let cs = g('ColorSpace');
    if (cs instanceof PDFArray && cs.size() === 2 && cs.get(0) === PDFName.of('ICCBased')) {
      const icc = ctx.lookup(cs.get(1)); const nComp = icc instanceof PDFStream ? num(icc.dict.get(PDFName.of('N'))) : undefined;
      cs = nComp === 1 ? PDFName.of('DeviceGray') : nComp === 3 ? PDFName.of('DeviceRGB') : undefined;
    }
    if (cs !== PDFName.of('DeviceRGB') && cs !== PDFName.of('DeviceGray')) continue;
    const gray = cs === PDFName.of('DeviceGray');
    let f = g('Filter'); if (f instanceof PDFArray && f.size() === 1) f = ctx.lookup(f.get(0));
    const drawn: [number, number] = [Math.max(...us.map(u => u.w)), Math.max(...us.map(u => u.h))];
    if (!(drawn[0] > 0 && drawn[1] > 0)) continue;
    if (f === PDFName.of('DCTDecode')) {
      if (g('DecodeParms')) continue;
      out.push({ id, width: w, height: h, kind: 'jpeg', gray, data: s.contents, stored: s.contents.length, drawn });
    } else if (f === PDFName.of('FlateDecode')) {
      let data: Uint8Array | null;
      try { data = decodePDFRawStream(s).decode(); } catch { continue; }
      // pdf-lib inflates but does not undo a predictor (Part 4: canvas.pdf's PNG-predicted images came out as edge noise).
      const parms = g('DecodeParms');
      if (parms) {
        if (!(parms instanceof PDFDict)) continue;
        const pn = (k: string) => { const v = parms.get(PDFName.of(k)); return v === undefined ? undefined : num(v instanceof PDFRef ? ctx.lookup(v) : v); };
        data = unpredict(data, { predictor: pn('Predictor') ?? 1, colors: pn('Colors') ?? 1, bpc: pn('BitsPerComponent') ?? 8, columns: pn('Columns') ?? 1 }, w, gray ? 1 : 3);
        if (!data) continue;
      }
      if (data.length < w * h * (gray ? 1 : 3)) continue;
      out.push({ id, width: w, height: h, kind: 'raw', gray, data: data.subarray(0, w * h * (gray ? 1 : 3)), stored: s.contents.length, drawn });
    }
  }
  return out;
}

/** Puts a new JPEG in place of an image stream, keeping its soft mask and other entries (a soft mask may have its own size). */
export function replaceImage(doc: PDFDocument, id: string, jpeg: Uint8Array, width: number, height: number, gray: boolean) {
  const ctx = doc.context, m = /^(\d+) (\d+) R$/.exec(id);
  if (!m) return false;
  const ref = PDFRef.of(Number(m[1]), Number(m[2]));
  const old = ctx.lookup(ref);
  if (!(old instanceof PDFRawStream)) return false;
  const dict = old.dict.clone(ctx);
  // An ICC-based colour space stays: the samples were decoded without colour conversion, so they are still in its space.
  const cs = dict.get(PDFName.of('ColorSpace')), icc = (cs instanceof PDFRef ? ctx.lookup(cs) : cs) instanceof PDFArray;
  for (const k of ['Filter', 'DecodeParms', 'Length', 'Width', 'Height', 'BitsPerComponent', 'Decode', ...(icc ? [] : ['ColorSpace'])]) dict.delete(PDFName.of(k));
  dict.set(PDFName.of('Width'), PDFNumber.of(width)); dict.set(PDFName.of('Height'), PDFNumber.of(height));
  if (!icc) dict.set(PDFName.of('ColorSpace'), PDFName.of(gray ? 'DeviceGray' : 'DeviceRGB'));
  dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8)); dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
  ctx.assign(ref, PDFRawStream.of(dict, jpeg));
  return true;
}
