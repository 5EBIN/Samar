// Drop-to-replace (Sebin, 2026-12-15, round 12 part 4), shared by the Website maker and the landing page generator.
// Picture boxes in a preview carry data-slot (hero, gallery-N, item-N), set at build time; only heroes that take a
// picture get one. In the preview each box takes a dropped file, a click, or Enter / Space (file picker), and shows
// "Drop a photo, or click" with the size it will be saved at. The picture is read on the device only (at most 4 MB),
// cropped to the box's shape around a focus point, scaled and saved as WebP (JPEG where WebP cannot be written).
// Exports never carry the marks or this UI: toHtml drops data-slot, and nothing here touches the page tree.
// Browser only.
import type { Img } from '@/engines/sitegen/gen';
import { IMG_SRC } from '@/engines/sitegen/vdom';

export const SLOT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** Largest picture accepted for a box. */
export const SLOT_MAX = 4 * 1024 * 1024;
export const WRONG_TYPE = 'That file is not a picture we can use. Drop a PNG, JPEG, WebP or GIF photo.';
export const TOO_BIG = 'That photo is over 4 MB. Use a smaller one.';
/** Longer side a dropped picture is saved at: the hero is drawn wide, a gallery photo less so, a product small. */
export const SLOT_SIDE = (slot: string) => (slot === 'hero' ? 1600 : slot.startsWith('gallery-') ? 1200 : 800);
/** The size a dropped picture is saved at for a box of this shape. */
export const slotSize = (slot: string, ratio: number) => {
  const side = SLOT_SIDE(slot);
  return ratio >= 1 ? { w: side, h: Math.max(1, Math.round(side / ratio)) } : { w: Math.max(1, Math.round(side * ratio)), h: side };
};
/** What a box is called in its label and in messages. */
export const slotName = (s: string) => (s === 'hero' ? 'the main picture' : s.startsWith('gallery-') ? `photo ${Number(s.slice(8)) + 1}` : `the picture of product ${s.slice(5)}`);
/** The crop of a w × h picture to `ratio` that keeps the focus point (0..1 each way) as near the middle as it can. */
export function cropTo(w: number, h: number, ratio: number, fx = 0.5, fy = 0.5) {
  const cl = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  if (!(ratio > 0)) return { sx: 0, sy: 0, sw: w, sh: h };
  if (w / h > ratio) { const sw = Math.max(1, Math.round(h * ratio)); return { sx: cl(Math.round(fx * w - sw / 2), 0, w - sw), sy: 0, sw, sh: h }; }
  const sh = Math.max(1, Math.round(w / ratio));
  return { sx: 0, sy: cl(Math.round(fy * h - sh / 2), 0, h - sh), sw: w, sh };
}

const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(b); });
/** Checks a file before it is read: the message to show, or null. */
export const slotFileError = (f: { type: string; size: number }) => (!SLOT_TYPES.includes(f.type) ? WRONG_TYPE : f.size > SLOT_MAX ? TOO_BIG : null);

/** The picture for a box: cropped to `ratio` around the focus point, scaled to the slot's side, WebP or JPEG. */
export async function readSlotPicture(f: Blob, slot: string, ratio: number, focus: { x: number; y: number } = { x: 0.5, y: 0.5 }): Promise<Img> {
  const bad = slotFileError(f);
  if (bad) throw new Error(bad);
  let bm: ImageBitmap;
  try { bm = await createImageBitmap(f); } catch { throw new Error(WRONG_TYPE); }
  try {
    const { sx, sy, sw, sh } = cropTo(bm.width, bm.height, ratio, focus.x, focus.y);
    const k = Math.min(1, SLOT_SIDE(slot) / Math.max(sw, sh)), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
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

/** What a preview does with a box: a file dropped on it, or a click / Enter / Space to choose one. */
/** `nudge` (optional): a box showing the user's own dropped photo moves its focus point by a share of the box (drag
 *  the photo, or the arrow keys), so they choose which part the crop keeps. */
export type SlotHooks = { drop(slot: string, f: File, ratio: number): void; pick(slot: string, ratio: number): void; nudge?(slot: string, dx: number, dy: number, ratio: number): void };
/** Preview-only style: the outline and the hint. Adopted into the preview's shadow root, never into a page. */
export const SLOT_CSS = ':host{position:relative}[data-slot]{cursor:pointer}[data-slot]:hover,[data-slot]:focus-visible,[data-slot].over{outline:3px dashed var(--acc,#2563eb);outline-offset:-3px}'
  + '.lk-slot-hint{position:absolute;z-index:5;pointer-events:none;max-width:calc(100% - 16px);padding:6px 10px;border-radius:8px;background:#0b1220;color:#fff;font:600 13px/1.3 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.lk-slot-hint[hidden]{display:none}';
export const ratioOf = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r.width / r.height : 4 / 3; };
export const hintText = (slot: string, ratio: number) => { const { w, h } = slotSize(slot, ratio); return `Drop a photo, or click · ${w} × ${h} px`; };

/** Makes each picture box in a preview's shadow root a drop and click target, keyboard included; returns the undo. */
export function armSlots(sh: ShadowRoot, hooks: SlotHooks, owned: ReadonlySet<string> = new Set()): () => void {
  const doc = sh.ownerDocument, host = sh.host as HTMLElement;
  const hint = doc.createElement('div');
  hint.className = 'lk-slot-hint'; hint.hidden = true; hint.setAttribute('aria-hidden', 'true');
  sh.append(hint);
  // Placed with a constructed style sheet, so the hint has no style attribute (the CSP has no 'unsafe-inline').
  const pos = new CSSStyleSheet();
  const keep = () => { if (!sh.adoptedStyleSheets.includes(pos)) sh.adoptedStyleSheets = [...sh.adoptedStyleSheets, pos]; };
  keep();
  const movable = (s: string) => !!hooks.nudge && owned.has(s);
  const label = (el: HTMLElement) => {
    const s = el.dataset.slot!, { w, h } = slotSize(s, ratioOf(el));
    const t = `Replace ${slotName(s)}: drop a photo, or click or press Enter to choose one. Saved at ${w} × ${h} px.`
      + (movable(s) ? ' Drag the photo or use the arrow keys to choose the part shown.' : '');
    el.setAttribute('aria-label', t); el.title = t;
  };
  for (const el of sh.querySelectorAll<HTMLElement>('[data-slot]')) { el.tabIndex = 0; el.draggable = false; el.setAttribute('role', 'button'); el.removeAttribute('aria-hidden'); label(el); }
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect(), hr = host.getBoundingClientRect();
    hint.textContent = hintText(el.dataset.slot!, ratioOf(el)) + (movable(el.dataset.slot!) ? ' · drag to move' : '');
    keep();
    pos.replaceSync(`.lk-slot-hint{left:${Math.round(Math.max(8, r.left - hr.left + 8))}px;top:${Math.round(Math.max(8, r.top - hr.top + 8))}px}`);
    hint.hidden = false;
  };
  const hide = () => { hint.hidden = true; };
  const target = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-slot]') ?? null;
  const over = (e: DragEvent) => { const el = target(e); if (!el) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; el.classList.add('over'); show(el); };
  const leave = (e: DragEvent) => { target(e)?.classList.remove('over'); hide(); };
  const drop = (e: DragEvent) => {
    const el = target(e); if (!el) return;
    e.preventDefault(); e.stopPropagation(); el.classList.remove('over'); hide();
    const f = e.dataTransfer?.files?.[0];
    if (f) hooks.drop(el.dataset.slot!, f, ratioOf(el));
  };
  // A drag on the user's own photo moves the crop; a press without a drag is a click (file picker).
  let pull: { el: HTMLElement; x: number; y: number; moved: boolean } | null = null, eat = false;
  const down = (e: PointerEvent) => { const el = target(e); if (!el || e.button !== 0 || !movable(el.dataset.slot!)) return; pull = { el, x: e.clientX, y: e.clientY, moved: false }; };
  const move = (e: PointerEvent) => {
    if (!pull) return;
    if (!pull.moved && Math.hypot(e.clientX - pull.x, e.clientY - pull.y) > 5) { pull.moved = true; hint.textContent = 'Let go to show this part'; }
    if (pull.moved) e.preventDefault();
  };
  const up = (e: PointerEvent) => {
    const p = pull; pull = null;
    if (!p?.moved) return;
    eat = true;
    const r = p.el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) hooks.nudge!(p.el.dataset.slot!, -(e.clientX - p.x) / r.width, -(e.clientY - p.y) / r.height, ratioOf(p.el));
  };
  const click = (e: Event) => {
    const el = target(e); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    if (eat) { eat = false; return; }
    hooks.pick(el.dataset.slot!, ratioOf(el));
  };
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
  const key = (e: KeyboardEvent) => {
    const el = target(e); if (!el) return;
    const a = ARROWS[e.key];
    if (a && movable(el.dataset.slot!)) { e.preventDefault(); hooks.nudge!(el.dataset.slot!, a[0], a[1], ratioOf(el)); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); hooks.pick(el.dataset.slot!, ratioOf(el));
  };
  const into = (e: Event) => { const el = target(e); if (el) { label(el); show(el); } };
  const out = (e: Event) => { if (target(e)) hide(); };
  const L: [string, EventListener, boolean][] = [['dragover', over as EventListener, false], ['dragleave', leave as EventListener, false], ['drop', drop as EventListener, false],
    ['click', click, true], ['keydown', key as EventListener, false], ['pointerdown', down as EventListener, false], ['pointermove', move as EventListener, false], ['pointerup', up as EventListener, false], ['focusin', into, false], ['focusout', out, false], ['mouseover', into, false], ['mouseout', out, false]];
  for (const [t, f, c] of L) sh.addEventListener(t, f, c);
  return () => { for (const [t, f, c] of L) sh.removeEventListener(t, f, c); hint.remove(); sh.adoptedStyleSheets = sh.adoptedStyleSheets.filter(x => x !== pos); };
}
