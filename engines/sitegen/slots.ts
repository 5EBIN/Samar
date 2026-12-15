// Drop-to-replace in the page tree (Sebin, 2026-12-15, round 12 part 4), shared by the Website maker and the landing
// page generator. Pure: no DOM. The preview's boxes carry data-slot; a dropped picture takes the place of the artwork
// or photo in that box, in one option only, and the option keeps its fingerprint and layout.
import type { Child, VNode } from './vdom';

/** Copies a tree, changing each element through f (children first). */
export function mapTree(n: Child, f: (v: VNode) => VNode): Child {
  if (Array.isArray(n)) return n.map(x => mapTree(x, f));
  if (n == null || n === false || typeof n !== 'object') return n;
  return f({ ...n, attrs: { ...n.attrs }, children: n.children.map(x => mapTree(x, f)) });
}
/** The page without preview-only marks. toHtml drops them as well; this is for trees drawn outside the preview (PNG). */
export const stripSlots = (n: Child): Child => mapTree(n, v => ('data-slot' in v.attrs ? { ...v, attrs: { ...v.attrs, 'data-slot': null } } : v));

/** A picture the user dropped onto a box in the preview. */
export type SlotPic = { src: string; w: number; h: number; alt?: string };
/** Boxes whose picture belongs to one option: the hero and the gallery photos. A Website maker product's picture is
 *  the product's own (its row), so a drop there changes the row, in every option. */
export const OPTION_SLOT = /^(?:hero|gallery-\d{1,2})$/;
/** The tree with the user's dropped pictures in those boxes. The hero becomes a plain picture (as when a photo is
 *  given) in the same box, with the box's own class; a gallery photo keeps its place, class and text. */
export function swapPictures(tree: VNode, over: Readonly<Record<string, SlotPic>>, alt: string): VNode {
  if (!Object.keys(over).some(k => OPTION_SLOT.test(k))) return tree;
  return mapTree(tree, v => {
    const s = v.attrs['data-slot'], pic = typeof s === 'string' ? over[s] : undefined;
    if (!pic || typeof s !== 'string' || !OPTION_SLOT.test(s)) return v;
    if (s === 'hero') {
      const cls = v.tag === 'img' ? v.attrs.class : 'im';
      return { tag: 'img', attrs: { class: cls, src: pic.src, alt: pic.alt || alt, width: pic.w, height: pic.h, 'data-slot': s }, children: [] };
    }
    return { ...v, attrs: { ...v.attrs, src: pic.src, width: pic.w, height: pic.h } };
  }) as VNode;
}
