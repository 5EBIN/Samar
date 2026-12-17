// The deck fonts as files, for the PDF and .pptx exports: the self-hosted WOFF files (scripts/vendor.mjs), checked
// against their sha256 and unpacked to plain TrueType/OpenType (WOFF 1 is the same tables, each zlib-compressed).
import { unzlibSync } from '@/engines/slide-export/libs';
import { sha256Hex } from '@/engines/cache/sha256';
import type { FaceId } from '@/engines/text-layout/layout';
import FONTS from '@/lib/slide-fonts.json';

export type FaceFiles = { face: FaceId; subsets: { subset: string; sfnt: Uint8Array; woff: Uint8Array }[] };
type Fetcher = (url: string) => Promise<Uint8Array>;

/** WOFF 1 → sfnt (TTF/OTF). Throws on anything that is not a well-formed WOFF 1 file. */
export function woffToSfnt(woff: Uint8Array): Uint8Array {
  const dv = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (dv.getUint32(0) !== 0x774f4646) throw new Error('Not a WOFF file');
  const flavor = dv.getUint32(4), n = dv.getUint16(12);
  const tables: { tag: number; checksum: number; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20, tag = dv.getUint32(e), off = dv.getUint32(e + 4), comp = dv.getUint32(e + 8), orig = dv.getUint32(e + 12);
    const raw = woff.subarray(off, off + comp), data = comp < orig ? unzlibSync(raw) : raw;
    if (data.length !== orig) throw new Error('Damaged WOFF table');
    tables.push({ tag, checksum: dv.getUint32(e + 16), data });
  }
  tables.sort((a, b) => a.tag - b.tag);
  let size = 12 + 16 * n;
  for (const t of tables) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size), o = new DataView(out.buffer);
  const es = Math.floor(Math.log2(n)), sr = 16 * 2 ** es;
  o.setUint32(0, flavor); o.setUint16(4, n); o.setUint16(6, sr); o.setUint16(8, es); o.setUint16(10, n * 16 - sr);
  let off = 12 + 16 * n;
  tables.forEach((t, i) => {
    const e = 12 + i * 16;
    o.setUint32(e, t.tag); o.setUint32(e + 4, t.checksum); o.setUint32(e + 8, off); o.setUint32(e + 12, t.data.length);
    out.set(t.data, off);
    off += (t.data.length + 3) & ~3;
  });
  return out;
}

const sameOrigin: Fetcher = async url => {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`Could not read ${url}`);
  return new Uint8Array(await r.arrayBuffer());
};

const loaded = new Map<string, Promise<FaceFiles>>();
/** One face's files (latin, then latin-ext), verified. A file that fails its check stops the export. */
export function faceFiles(face: FaceId, get: Fetcher = sameOrigin): Promise<FaceFiles> {
  const key = face;
  let p = loaded.get(key);
  if (!p) {
    const list = (FONTS.faces as Record<string, { subset: string; file: string; sha256: string }[]>)[face];
    if (!list) throw new Error(`No font files for ${face}`);
    p = Promise.all(list.map(async f => {
      const b = await get(f.file);
      if (sha256Hex(b) !== f.sha256) throw new Error('A font file failed its check, so the export stopped. Reload the page and try again.');
      return { subset: f.subset, sfnt: woffToSfnt(b), woff: b };
    })).then(subsets => ({ face, subsets }));
    p.catch(() => loaded.delete(key));
    loaded.set(key, p);
  }
  return p;
}

/** The OFL licence text of each family used, for NOTICE.txt. */
export async function fontLicences(families: string[], get: Fetcher = sameOrigin): Promise<string> {
  const lic = FONTS.licences as Record<string, string>;
  const parts = await Promise.all([...new Set(families)].sort().map(async f => `== ${f} ==\n` + new TextDecoder().decode(await get(lic[f]!))));
  return parts.join('\n\n');
}

export const FILE_NAME = (face: FaceId, subset: string) => `${face.replace('/', '-').replace(/\s+/g, '')}-${subset}.ttf`;

/** Unicode ranges of the two subsets (Fontsource's), so a browser fetches the extended file only when needed. */
const RANGE: Record<string, string> = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
/** @font-face rules with the faces' WOFF files inside, for the HTML deck. */
export async function fontFaceCss(faces: readonly FaceId[], get?: Fetcher): Promise<string> {
  const css: string[] = [];
  for (const face of faces) {
    const [family, weight] = face.split('/');
    for (const s of (await faceFiles(face, get)).subsets) {
      css.push(`@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;unicode-range:${RANGE[s.subset] ?? 'U+0000-FFFF'};src:url(data:font/woff;base64,${b64(s.woff)}) format('woff')}`);
    }
  }
  return css.join('');
}
