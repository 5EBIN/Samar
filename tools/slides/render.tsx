// Draws a laid-out slide (deck.ts) as SVG for the preview. The HTML deck printer draws the same items, so the export
// matches what the user sees. Text is placed line by line from the text-layout engine's own breaks.
import type { Faces, Item, SlideLayout, TextItem } from './deck';
import { H, textLines, W } from './deck';
import { shapePath } from './art';

const FAMILY: Record<string, string> = { 'DM Sans': "'DM Sans',system-ui,sans-serif", 'DM Serif Display': "'DM Serif Display',Georgia,serif",
  'Space Grotesk': "'Space Grotesk','DM Sans',sans-serif", 'IBM Plex Mono': "'IBM Plex Mono',ui-monospace,monospace" };
export const cssFont = (face: string) => { const [f, w] = face.split('/'); return { fontFamily: FAMILY[f!] ?? f, fontWeight: Number(w) }; };

function TextSvg({ t, acc }: { t: TextItem; acc: string }) {
  const f = cssFont(t.face);
  return (
    <g>
      {textLines(t).map((l, i) => (
        <g key={i}>
          {t.marker && l.first ? (t.marker === 'bullet'
            ? <circle cx={t.x + 10} cy={l.y - t.size * 0.33} r={Math.max(4, t.size * 0.18)} fill={acc} />
            : <text x={t.x} y={l.y} fill={acc} fontFamily={f.fontFamily} fontWeight={700} fontSize={t.size}>{(t.start ?? 1) + l.para}.</text>) : null}
          <text x={l.x} y={l.y} fill={t.colour} fontFamily={f.fontFamily} fontWeight={f.fontWeight} fontSize={t.size} letterSpacing={t.track ? t.track * t.size : undefined} xmlSpace="preserve">{l.text}</text>
        </g>
      ))}
    </g>
  );
}

function ItemSvg({ i, acc }: { i: Item; acc: string }) {
  switch (i.kind) {
    case 'text': return <TextSvg t={i} acc={acc} />;
    case 'rect': return <rect x={i.x} y={i.y} width={i.w} height={i.h} rx={i.radius ?? 0} fill={i.fill} opacity={i.opacity ?? 1} />;
    case 'ellipse': return <ellipse cx={i.x + i.w / 2} cy={i.y + i.h / 2} rx={i.w / 2} ry={i.h / 2} fill={i.fill} opacity={i.opacity ?? 1} />;
    case 'line': return <line x1={i.x1} y1={i.y1} x2={i.x2} y2={i.y2} stroke={i.colour} strokeWidth={i.width} strokeLinecap="round" />;
    case 'picture': return <rect x={i.x} y={i.y} width={i.w} height={i.h} rx={i.radius} fill={i.fill} />;
    case 'art': return <g>{i.shapes.map((sh, k) => sh.fill
      ? <path key={k} d={shapePath(sh)} fill={sh.fill} opacity={sh.opacity ?? 1} />
      : <path key={k} d={shapePath(sh)} fill="none" stroke={sh.stroke} strokeWidth={sh.strokeWidth ?? 1} strokeLinejoin="round" opacity={sh.opacity ?? 1} />)}</g>;
  }
}

export function SlideSvg({ s, acc, label, picture }: { s: SlideLayout; acc: string; faces?: Faces; label: string; picture?: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="slide-svg">
      <rect width={W} height={H} fill={s.bg} />
      {s.items.map((i, k) => i.kind === 'picture' && picture
        ? <g key={k}><clipPath id={`pc${s.index}-${k}`}><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={i.radius} /></clipPath>
            <image href={picture} x={i.x} y={i.y} width={i.w} height={i.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#pc${s.index}-${k})`} /></g>
        : <ItemSvg key={k} i={i} acc={acc} />)}
    </svg>
  );
}
