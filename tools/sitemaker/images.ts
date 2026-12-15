// Pictures for the Website maker (part 6D): read on the device, never sent anywhere, scaled so the longer side is at
// most 800 px and saved as WebP (JPEG where the browser cannot write WebP). Browser only.
import type { Img } from '@/engines/sitegen/gen';
import { IMG_SRC } from '@/engines/sitegen/vdom';

export const IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** Largest picture accepted before scaling. */
export const MAX_IN = 15 * 1024 * 1024;
export const MAX_SIDE = 800;
/** Longer side of a picture dropped on a box in the preview (part 6E): the hero is drawn wide, a gallery photo less so. */
export const SLOT_SIDE = (slot: string) => (slot === 'hero' ? 1600 : slot.startsWith('gallery-') ? 1200 : MAX_SIDE);
/** The size a dropped picture is saved at for a box of this shape. */
export const slotSize = (slot: string, ratio: number) => {
  const side = SLOT_SIDE(slot);
  return ratio >= 1 ? { w: side, h: Math.max(1, Math.round(side / ratio)) } : { w: Math.max(1, Math.round(side * ratio)), h: side };
};

const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(b); });

/** The longer side scaled to at most `side`, keeping the shape. */
export const fitSize = (w: number, h: number, side = MAX_SIDE) => {
  const k = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
};

/** Reads a picture, scales it to at most `side` px (800 by default) and encodes it as WebP (or JPEG). Optionally
 *  crops to a ratio first (the centre is kept). */
export async function readPicture(f: Blob & { name?: string }, ratio?: number, side = MAX_SIDE): Promise<Img> {
  if (!IMG_TYPES.includes(f.type)) throw new Error('Use a PNG, JPEG, WebP or GIF image.');
  if (f.size > MAX_IN) throw new Error('That image is over 15 MB. Use a smaller one.');
  const bm = await createImageBitmap(f);
  try {
    let sx = 0, sy = 0, sw = bm.width, sh = bm.height;
    if (ratio && ratio > 0) {
      if (sw / sh > ratio) { const w = Math.round(sh * ratio); sx = Math.round((sw - w) / 2); sw = w; }
      else { const h0 = Math.round(sw / ratio); sy = Math.round((sh - h0) / 2); sh = h0; }
    }
    const { w, h } = fitSize(sw, sh, side);
    const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d');
    if (!g) throw new Error('This browser cannot scale pictures.');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bm, sx, sy, sw, sh, 0, 0, w, h);
    let blob = await cv.convertToBlob({ type: 'image/webp', quality: 0.82 });
    if (blob.type !== 'image/webp') blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    const src = await dataUrl(blob);
    if (!IMG_SRC.test(src)) throw new Error('Could not read that image.');
    return { src, w, h, alt: '' };
  } finally { bm.close(); }
}
