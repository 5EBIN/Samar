// Moving things on a slide by hand (Sebin, 12-17: "text, box, table to be recognised and then movable").
// The parts of a laid-out slide are grouped into things a person sees as one: a text block, a card with everything
// inside it, a table or a chart. The person drags a group (or moves it with the arrow keys) and the offset is kept per
// slide and applied to the preview and every export. Nothing here picks, scores or changes a layout on its own: the
// layout engine's output is untouched and the only input is the person's own drag (design-around note for the lawyer:
// user-moved items are user input, not automated layout selection).
import type { Item, SlideLayout, TextItem } from './deck';
import { H, W } from './deck';
import type { ArtShape } from './art';

export type Box = { x: number; y: number; w: number; h: number };
export type GroupKind = 'text' | 'box' | 'table' | 'chart';
export type Group = Box & { id: string; kind: GroupKind; label: string; idx: number[] };
export type Offset = { dx: number; dy: number };
/** Offsets by group id for one slide. */
export type Moves = Record<string, Offset>;

export function boxOf(i: Item): Box {
  if (i.kind === 'line') return { x: Math.min(i.x1, i.x2), y: Math.min(i.y1, i.y2), w: Math.abs(i.x2 - i.x1), h: Math.abs(i.y2 - i.y1) };
  return { x: i.x, y: i.y, w: i.w, h: i.h };
}

const textOf = (t: TextItem) => t.paras.flat().map(l => l.text).join(' ').replace(/\s+/g, ' ').trim();
const union = (bs: Box[]): Box => {
  const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
  return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y };
};
const inside = (b: Box, c: Box) => { const cx = b.x + b.w / 2, cy = b.y + b.h / 2; return cx >= c.x && cx <= c.x + c.w && cy >= c.y && cy <= c.y + c.h; };
const same = (a: Box, b: Box) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;
const short = (s: string) => (s.length > 40 ? s.slice(0, 39) + '…' : s);

/** The movable groups of a slide. Background art, decoration and the picture box are not moved (the picture box keeps
 *  its own drag, which picks the part of the photo shown). */
export function moveGroups(s: SlideLayout): Group[] {
  const used = new Set<number>(), out: Group[] = [];
  const fixed = (i: Item) => i.kind === 'picture' || (i.kind === 'art' && !i.icon) || ((i.kind === 'rect' || i.kind === 'ellipse') && i.deco);
  const add = (kind: GroupKind, label: string, idx: number[]) => {
    idx.forEach(k => used.add(k));
    // Text effects drawn over a text block (underline, highlight) move with it.
    const boxes = idx.map(k => boxOf(s.items[k]!));
    s.items.forEach((it, k) => { if (!used.has(k) && it.kind === 'art' && !it.icon && boxes.some(b => same(b, boxOf(it)))) { idx.push(k); used.add(k); } });
    out.push({ kind, label, idx, ...union(idx.map(k => boxOf(s.items[k]!))), id: '' });
  };
  const titleK = s.items.findIndex(i => i.kind === 'text' && i.role === 'title');
  if (titleK >= 0) add('text', textOf(s.items[titleK] as TextItem), [titleK]);
  // A table or a chart: everything below the title that is not fixed.
  if (s.type === 'comparison' || s.type === 'chart') {
    const idx = s.items.flatMap((i, k) => (used.has(k) || fixed(i) ? [] : [k]));
    if (idx.length) add(s.type === 'chart' ? 'chart' : 'table', s.type === 'chart' ? 'chart' : 'table', idx);
  }
  // Cards: the card and what sits inside it.
  s.items.forEach((c, k) => {
    if (used.has(k) || c.kind !== 'rect' || !c.card) return;
    const cb = boxOf(c), idx = [k, ...s.items.flatMap((i, j) => (j !== k && !used.has(j) && !fixed(i) && !(i.kind === 'rect' && i.card) && inside(boxOf(i), cb) ? [j] : []))];
    const first = idx.map(j => s.items[j]!).find((i): i is TextItem => i.kind === 'text');
    add('box', first ? textOf(first) : 'box', idx);
  });
  // Any other text on its own.
  s.items.forEach((i, k) => { if (!used.has(k) && i.kind === 'text') add('text', textOf(i), [k]); });
  // Ids from what a group says, so an offset stays with its text when other slides change.
  const seen = new Map<string, number>();
  for (const g of out) {
    const base = `${g.kind}:${g.label.slice(0, 60)}`, n = seen.get(base) ?? 0;
    seen.set(base, n + 1); g.id = n ? `${base}#${n}` : base; g.label = short(g.label);
  }
  return out;
}

/** An offset that keeps the group's box on the slide. */
export function clampMove(g: Box, o: Offset): Offset {
  return { dx: Math.round(Math.min(W - g.x - g.w, Math.max(-g.x, o.dx))), dy: Math.round(Math.min(H - g.y - g.h, Math.max(-g.y, o.dy))) };
}

function shift(i: Item, dx: number, dy: number): Item {
  if (i.kind === 'line') return { ...i, x1: i.x1 + dx, x2: i.x2 + dx, y1: i.y1 + dy, y2: i.y2 + dy };
  if (i.kind === 'art') return { ...i, x: i.x + dx, y: i.y + dy, shapes: i.shapes.map(sh => shiftShape(sh, dx, dy)) };
  return { ...i, x: i.x + dx, y: i.y + dy };
}

function shiftShape(sh: ArtShape, dx: number, dy: number): ArtShape {
  return { ...sh, rings: sh.rings.map(r => r.map(([x, y]) => [x + dx, y + dy] as [number, number])) };
}

/** The slide with the person's offsets applied. With no offsets the same object comes back. */
export function applyMoves(s: SlideLayout, mv: Moves | undefined, groups = moveGroups(s)): SlideLayout {
  if (!mv || !Object.keys(mv).length) return s;
  const items = s.items.slice();
  for (const g of groups) {
    const o = mv[g.id];
    if (!o) continue;
    const { dx, dy } = clampMove(g, o);
    if (dx || dy) for (const k of g.idx) items[k] = shift(items[k]!, dx, dy);
  }
  return { ...s, items };
}

/** Key of a slide part for its offsets. */
export const slideMoveKey = (s: SlideLayout) => `${s.index}.${s.part[0]}`;
