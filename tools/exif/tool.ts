// Remove EXIF and location: the demo's exif tool. The scan reads the file's own bytes (no library, every read bounds-checked);
// the clean copy is a fresh encode by the browser, which writes no metadata at all.
import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export type Found = { label: string; value: string; where?: boolean }[];

const NAMES: Record<number, string> = { 0x010f: 'Camera make', 0x0110: 'Camera model', 0x0132: 'Date changed', 0x0131: 'Software', 0x013b: 'Artist', 0x8298: 'Copyright' };
const SUB: Record<number, string> = { 0x9003: 'Date taken', 0xa434: 'Lens', 0xa431: 'Camera serial number', 0xa430: 'Owner name' };
const MAX_ENTRIES = 512;

/** A reader that returns null instead of reading past the end. */
function reader(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const ok = (p: number, n: number) => Number.isInteger(p) && p >= 0 && p + n <= b.length;
  return {
    u8: (p: number) => (ok(p, 1) ? v.getUint8(p) : null),
    u16: (p: number, le = false) => (ok(p, 2) ? v.getUint16(p, le) : null),
    u32: (p: number, le = false) => (ok(p, 4) ? v.getUint32(p, le) : null),
    ascii: (p: number, n: number) => (ok(p, n) ? String.fromCharCode(...b.subarray(p, p + n)) : null),
    len: b.length,
  };
}
const clean = (s: string) => s.replace(/\0+$/, '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 64);

/** Reads a TIFF/EXIF block (from its "II" or "MM" header): IFD0 names, the EXIF sub-IFD, and GPS as decimal degrees. */
export function readTiff(b: Uint8Array, out: Found) {
  const r = reader(b);
  const bo = r.ascii(0, 2);
  if (bo !== 'II' && bo !== 'MM') return;
  const le = bo === 'II';
  const g16 = (p: number) => r.u16(p, le), g32 = (p: number) => r.u32(p, le);
  const seen = new Set<number>();
  const entries = (ifd: number | null) => {
    const list: { tag: number; type: number; cnt: number; at: number }[] = [];
    if (ifd === null || seen.has(ifd)) return list;
    seen.add(ifd);
    const n = g16(ifd);
    if (n === null) return list;
    for (let i = 0; i < Math.min(n, MAX_ENTRIES); i++) {
      const e = ifd + 2 + i * 12, tag = g16(e), type = g16(e + 2), cnt = g32(e + 4);
      if (tag === null || type === null || cnt === null) break;
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 } as Record<number, number>)[type] ?? 1;
      const at = size * cnt > 4 ? g32(e + 8) : e + 8;
      if (at !== null) list.push({ tag, type, cnt, at });
    }
    return list;
  };
  const text = (e: { type: number; cnt: number; at: number }) => (e.type === 2 ? clean(r.ascii(e.at, Math.min(e.cnt, 200)) ?? '') : '');
  const rational = (p: number) => { const a = g32(p), d = g32(p + 4); return a === null || d === null || d === 0 ? null : a / d; };
  const ifd0 = entries(g32(4));
  let exifIfd: number | null = null, gpsIfd: number | null = null;
  for (const e of ifd0) {
    if (e.tag === 0x8769) exifIfd = g32(e.at);
    else if (e.tag === 0x8825) gpsIfd = g32(e.at);
    else if (NAMES[e.tag]) out.push({ label: NAMES[e.tag]!, value: text(e) || 'present' });
  }
  for (const e of entries(exifIfd)) if (SUB[e.tag]) out.push({ label: SUB[e.tag]!, value: text(e) || 'present' });
  if (gpsIfd !== null) {
    const g = entries(gpsIfd);
    const ref = (t: number) => { const e = g.find(x => x.tag === t); return e ? r.ascii(e.at, 1) : null; };
    const deg = (t: number) => {
      const e = g.find(x => x.tag === t && x.type === 5 && x.cnt >= 3);
      if (!e) return null;
      const [d, m, s] = [rational(e.at), rational(e.at + 8), rational(e.at + 16)];
      return d === null || m === null || s === null ? null : d + m / 60 + s / 3600;
    };
    const lat = deg(2), lon = deg(4);
    const value = lat !== null && lon !== null && lat <= 90 && lon <= 180
      ? `${(ref(1) === 'S' ? -lat : lat).toFixed(5)}, ${(ref(3) === 'W' ? -lon : lon).toFixed(5)}`
      : 'present';
    if (g.length) out.push({ label: 'GPS location', value, where: true });
  }
}

/** Lists the hidden data in a JPEG, PNG or WebP file. Never throws: a damaged file gives what could be read. */
export function scanMeta(buf: ArrayBuffer): Found {
  const b = new Uint8Array(buf), r = reader(b), out: Found = [];
  if (r.u16(0) === 0xffd8) {
    let o = 2;
    while (o < r.len - 4) {
      const m = r.u16(o), len = r.u16(o + 2);
      if (m === null || len === null || (m & 0xff00) !== 0xff00) break;
      if (m === 0xffda || m === 0xffd9) break;
      const body = b.subarray(o + 4, Math.min(r.len, o + 2 + len));
      if (m === 0xffe1 && r.ascii(o + 4, 6) === 'Exif\0\0') { out.push({ label: 'EXIF', value: kb(len) }); readTiff(body.subarray(6), out); }
      else if (m === 0xffe1 && r.ascii(o + 4, 28) === 'http://ns.adobe.com/xap/1.0/') out.push({ label: 'XMP', value: kb(len) });
      else if (m === 0xffed) out.push({ label: 'Photoshop and IPTC', value: kb(len) });
      else if (m === 0xffe2 && r.ascii(o + 4, 11) === 'ICC_PROFILE') out.push({ label: 'Colour profile', value: kb(len) });
      else if (m === 0xfffe) out.push({ label: 'Comment', value: clean(new TextDecoder('latin1').decode(body)) || 'present' });
      if (len < 2) break;
      o += 2 + len;
    }
  } else if (r.u32(0) === 0x89504e47 && r.u32(4) === 0x0d0a1a0a) {
    let o = 8;
    while (o + 8 <= r.len) {
      const len = r.u32(o), type = r.ascii(o + 4, 4);
      if (len === null || type === null || o + 12 + len > r.len) break;
      const body = b.subarray(o + 8, o + 8 + len);
      if (type === 'eXIf') { out.push({ label: 'EXIF', value: kb(len) }); readTiff(body, out); }
      else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
        const z = body.indexOf(0), key = clean(new TextDecoder('latin1').decode(body.subarray(0, z < 0 ? body.length : z)));
        out.push({ label: key === 'XML:com.adobe.xmp' ? 'XMP' : `Text: ${key || 'unnamed'}`, value: type === 'tEXt' && z >= 0 ? clean(new TextDecoder('latin1').decode(body.subarray(z + 1))) || 'present' : kb(len) });
      } else if (type === 'tIME') out.push({ label: 'Date changed', value: 'present' });
      else if (type === 'iCCP') out.push({ label: 'Colour profile', value: kb(len) });
      if (type === 'IEND') break;
      o += 12 + len;
    }
  } else if (r.ascii(0, 4) === 'RIFF' && r.ascii(8, 4) === 'WEBP') {
    let o = 12;
    while (o + 8 <= r.len) {
      const type = r.ascii(o, 4), len = r.u32(o + 4, true);
      if (type === null || len === null || o + 8 + len > r.len) break;
      if (type === 'EXIF') { out.push({ label: 'EXIF', value: kb(len) }); const body = b.subarray(o + 8, o + 8 + len); readTiff(r.ascii(o + 8, 6) === 'Exif\0\0' ? body.subarray(6) : body, out); }
      else if (type === 'XMP ') out.push({ label: 'XMP', value: kb(len) });
      else if (type === 'ICCP') out.push({ label: 'Colour profile', value: kb(len) });
      o += 8 + len + (len & 1);
    }
  }
  return out;
}

export const Options = z.object({}).strict();
export type Options = z.infer<typeof Options>;

export const exif: ToolDef<Options> = {
  id: 'exif',
  engines: ['canvas'],
  accepts: ['image/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts) {
    checkInput(this, files);
    Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image.');
    const found = scanMeta(f.bytes);
    // The browser's encoder writes pixels only; JPEG gets a white background where the image was transparent.
    const type = f.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const r = await ctx.run('canvas', { op: 'encode', image: f.bytes, type, quality: 0.92 });
    const left = scanMeta(r.bytes!.slice().buffer).filter(x => x.label !== 'Colour profile');
    if (left.length) throw new ToolError('The clean copy still had hidden data, so it was not saved.');
    const name = baseName(f.name) + '-clean' + (type === 'image/png' ? '.png' : '.jpg');
    return {
      files: [{ name, type, bytes: r.bytes! }],
      message: found.length ? `Removed ${found.length} hidden item${found.length === 1 ? '' : 's'}${found.some(x => x.where) ? ', including the GPS location' : ''}.` : 'No hidden data found. The copy is clean too.',
      stats: { found: found.length },
    };
  },
};
