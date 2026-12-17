// Written checks on laid-out slides (docs/slide-maker.md §8). They verify; they never choose or compare layouts
// (design-around rule 6). Overflow and minimum size are handled by the layout's own shrink-then-split; anything
// left over, and every other check, is reported to the user.
import { contrast, H, MIN, W, type Item, type SlideLayout, type TextItem } from './deck';

export type Finding = { slide: number; check: 'overflow' | 'min-size' | 'contrast' | 'balance' | 'symmetry' | 'density' | 'alignment'; detail: string };

const textHeight = (t: TextItem) => t.paras.reduce((h, p) => h + p.length * t.size * t.lineHeight, 0) + t.gap * Math.max(0, t.paras.length - 1);
const inks = (t: TextItem) => t.paras.flat().reduce((a, l) => a + l.width * t.size * 0.55, 0);
const minOf: Partial<Record<TextItem['role'], number>> = { title: MIN.title, body: MIN.body, figure: MIN.figure, quote: MIN.quote, caption: MIN.caption, label: MIN.caption };

/** The colour behind a text box: the last solid shape (not a decoration) that covers it, else the slide. */
function behind(s: SlideLayout, t: TextItem): string {
  let bg = s.bg;
  for (const i of s.items) {
    if (i === t) break;
    if ((i.kind === 'rect' || i.kind === 'ellipse') && !i.deco && (i.opacity ?? 1) === 1 && i.x <= t.x + 1 && i.y <= t.y + 1 && i.x + i.w >= t.x + t.w - 1 && i.y + i.h >= t.y + Math.min(t.h, textHeight(t)) - 1) bg = i.fill;
  }
  return bg;
}

export function checkSlide(s: SlideLayout, n: number): Finding[] {
  const out: Finding[] = [], texts = s.items.filter((i): i is TextItem => i.kind === 'text');
  for (const t of texts) {
    const lines = t.paras.flat();
    if (lines.length && (textHeight(t) > t.h + 1 || lines.some(l => l.width > t.w - (t.indent ?? 0) + 1))) out.push({ slide: n, check: 'overflow', detail: `${t.role} text runs outside its box` });
    const min = minOf[t.role];
    if (min && t.size < min) out.push({ slide: n, check: 'min-size', detail: `${t.role} at ${t.size}px, below ${min}px` });
    const large = t.size >= 24 || (t.size >= 18.66 && /\/(500|700)$/.test(t.face));
    const r = contrast(t.colour, behind(s, t));
    if (lines.length && r < (large ? 3 : 4.5)) out.push({ slide: n, check: 'contrast', detail: `${t.role} contrast ${r.toFixed(2)}:1` });
    if (t.x < -1 || t.y < -1 || t.x + t.w > W + 1 || t.y + t.h > H + 1) out.push({ slide: n, check: 'overflow', detail: `${t.role} box outside the slide` });
  }
  // Balance: the centroid of visual weight (ink area) stays near the slide's optical centre.
  let wx = 0, wy = 0, wt = 0, left = 0, right = 0;
  for (const t of texts) {
    const ink = inks(t), cy = t.y + Math.min(t.h, textHeight(t)) / 2;
    t.paras.flat().forEach((l, i) => {
      const x0 = t.align === 'center' ? t.x + (t.w - l.width) / 2 : t.x + (t.indent ?? 0);
      const wgt = l.width * t.size, cx = x0 + l.width / 2;
      wx += cx * wgt; wt += wgt; left += Math.max(0, Math.min(W / 2, x0 + l.width) - x0) * t.size; right += Math.max(0, x0 + l.width - Math.max(W / 2, x0)) * t.size;
      void i;
    });
    wy += cy * ink;
  }
  let totalInk = texts.reduce((a, t) => a + inks(t), 0);
  // Solid shapes (bars, table headers, pictures) weigh by their area; decorations and full-slide fills do not.
  for (const i of s.items) {
    if ((i.kind !== 'rect' && i.kind !== 'ellipse' && i.kind !== 'picture') || ('deco' in i && i.deco) || (i.w >= W - 1 && i.h >= H - 1)) continue;
    const a = i.w * i.h * 0.5;
    wx += (i.x + i.w / 2) * a; wt += a; wy += (i.y + i.h / 2) * a; totalInk += a;
  }
  if (wt) {
    const cx = wx / wt, cy = wy / Math.max(1e-9, totalInk), d = Math.hypot((cx - W / 2) / W, (cy - H * 0.47) / H);
    if (d > 0.36) out.push({ slide: n, check: 'balance', detail: `weight centre ${(d * 100).toFixed(0)}% from the middle` });
  }
  if (['title', 'number', 'quote', 'section'].includes(s.type) && texts.every(t => t.align === 'center' || t.role === 'label') && left + right > 0) {
    const ratio = left / Math.max(1e-9, right);
    if (ratio < 0.6 || ratio > 1.67) out.push({ slide: n, check: 'symmetry', detail: `left/right weight ${ratio.toFixed(2)}` });
  }
  for (const t of texts.filter(x => x.role === 'body')) {
    const cover = inks(t) * t.lineHeight / (t.w * t.h);
    if (cover > 0.95) out.push({ slide: n, check: 'density', detail: `body text fills ${(cover * 100).toFixed(0)}% of its box` });
  }
  if (!['comparison', 'chart'].includes(s.type)) {
    const edges = new Set(texts.filter(t => t.align === 'left').map(t => Math.round(t.x + (t.indent ?? 0))));
    if (edges.size > 3) out.push({ slide: n, check: 'alignment', detail: `${edges.size} different left edges` });
  }
  return out;
}

export const checkDeck = (slides: readonly SlideLayout[]) => slides.flatMap((s, i) => checkSlide(s, i + 1));
export type { Item };
