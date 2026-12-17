// The HTML deck printer (docs/slide-maker.md §9): one file, slides as sections of inline SVG drawn from the same items
// as the preview. Navigation needs no script: each slide is a full-height section with scroll snapping, so Page Down,
// Space and the arrow keys move one slide, and touch scrolling works. A print style sheet gives one slide per page.
// No script, no inline event handlers, no external requests. Output is CC0.
import { lineMetrics } from '@/engines/text-layout/layout';
import { H, W, type DeckLayout, type Item, type TextItem } from './deck';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const n = (v: number) => String(Math.round(v * 100) / 100);
const FAMILY: Record<string, string> = { 'DM Sans': "'DM Sans',system-ui,sans-serif", 'DM Serif Display': "'DM Serif Display',Georgia,serif",
  'Space Grotesk': "'Space Grotesk','DM Sans',sans-serif", 'IBM Plex Mono': "'IBM Plex Mono',ui-monospace,monospace" };

export function lines(t: TextItem) {
  const { ascent, descent } = lineMetrics(t.face, t.size), lh = t.size * t.lineHeight, lead = (lh - ascent - descent) / 2;
  const out: { text: string; x: number; y: number; para: number; first: boolean }[] = [];
  let y = t.y;
  t.paras.forEach((p, pi) => { p.forEach((l, li) => { out.push({ text: l.text, x: t.align === 'center' ? t.x + (t.w - l.width) / 2 : t.x + (t.indent ?? 0), y: y + lead + ascent, para: pi, first: li === 0 }); y += lh; }); y += t.gap; });
  return out;
}

function itemSvg(i: Item, acc: string): string {
  switch (i.kind) {
    case 'rect': return `<rect x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" rx="${n(i.radius ?? 0)}" fill="${i.fill}"${i.opacity != null && i.opacity !== 1 ? ` opacity="${i.opacity}"` : ''}/>`;
    case 'ellipse': return `<ellipse cx="${n(i.x + i.w / 2)}" cy="${n(i.y + i.h / 2)}" rx="${n(i.w / 2)}" ry="${n(i.h / 2)}" fill="${i.fill}"${i.opacity != null && i.opacity !== 1 ? ` opacity="${i.opacity}"` : ''}/>`;
    case 'line': return `<line x1="${n(i.x1)}" y1="${n(i.y1)}" x2="${n(i.x2)}" y2="${n(i.y2)}" stroke="${i.colour}" stroke-width="${n(i.width)}" stroke-linecap="round"/>`;
    case 'picture': return `<rect x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" rx="${n(i.radius)}" fill="${i.fill}"/>`;
    case 'text': {
      const [fam, w] = i.face.split('/'), ff = esc(FAMILY[fam!] ?? fam!);
      return lines(i).map(l => (i.marker && l.first ? (i.marker === 'bullet'
        ? `<circle cx="${n(i.x + 10)}" cy="${n(l.y - i.size * 0.33)}" r="${n(Math.max(4, i.size * 0.18))}" fill="${acc}"/>`
        : `<text x="${n(i.x)}" y="${n(l.y)}" fill="${acc}" font-family="${ff}" font-weight="700" font-size="${n(i.size)}">${(i.start ?? 1) + l.para}.</text>`) : '')
        + `<text x="${n(l.x)}" y="${n(l.y)}" fill="${i.colour}" font-family="${ff}" font-weight="${w}" font-size="${n(i.size)}" xml:space="preserve">${esc(l.text)}</text>`).join('');
    }
  }
}

/** The deck as one HTML file. `fontCss` is @font-face rules with the fonts inside (data: URLs), or empty. `pictures`
 *  maps a slide's index to a data: URL for its picture slot. */
export function printHtml(deck: DeckLayout, title: string, fontCss = '', pictures: Record<number, string> = {}): string {
  const acc = deck.palette.acc;
  const slides = deck.slides.map((s, k) => {
    const body = s.items.map((i, j) => i.kind === 'picture' && pictures[s.index]?.startsWith('data:image/')
      ? `<clipPath id="c${k}-${j}"><rect x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" rx="${n(i.radius)}"/></clipPath><image href="${esc(pictures[s.index]!)}" x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#c${k}-${j})"/>`
      : itemSvg(i, acc)).join('');
    const notes = s.notes.length ? `<aside class="notes">${s.notes.map(esc).join('<br>')}</aside>` : '';
    return `<section id="s${k + 1}" aria-label="Slide ${k + 1}"><svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Slide ${k + 1}"><rect width="${W}" height="${H}" fill="${s.bg}"/>${body}</svg>${notes}</section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
<title>${esc(title || 'Slides')}</title>
<style>${fontCss}
html{scroll-snap-type:y mandatory;background:#111}body{margin:0}
section{scroll-snap-align:start;min-height:100vh;display:grid;place-items:center;padding:2vh 2vw;box-sizing:border-box}
section svg{width:min(96vw,170vh);height:auto;box-shadow:0 8px 30px #0006}
.notes{display:none}
@media print{@page{size:13.333in 7.5in;margin:0}html{background:none}section{min-height:0;height:7.5in;padding:0;break-after:page}section svg{width:13.333in;height:7.5in;box-shadow:none}}
</style></head><body>
${slides}
</body></html>
`;
}
