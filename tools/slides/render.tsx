// Draws a laid-out slide (deck.ts) as SVG for the preview. The HTML deck printer draws the same items, so the export
// matches what the user sees. Text is placed line by line from the text-layout engine's own breaks.
import { useRef } from 'react';
import type { Faces, Item, SlideLayout, TextItem } from './deck';
import { H, textLines, W } from './deck';
import { shapePath } from './art';
import type { Group, Moves } from './move';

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

/** The picture box's controls in the preview (Sebin, 12-17: the landing page's smart picture drop on slides): the box
 *  takes a click, Enter or Space (file picker), a drag or the arrow keys (the part of the photo shown). */
export type SlotProps = { hint: string; label: string; onPick(): void; onMove(dx: number, dy: number): void; onMoved(): void };

/** Moving text, cards, tables and charts by hand (move.ts): `groups` come from the slide before any offset. */
export type MoveProps = { groups: Group[]; moves: Moves | undefined; onMove(g: Group, dx: number, dy: number): void };

export function SlideSvg({ s, acc, label, picture, slot, move }: { s: SlideLayout; acc: string; faces?: Faces; label: string; picture?: string; slot?: SlotProps; move?: MoveProps }) {
  const box = s.items.find(i => i.kind === 'picture');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role={slot || move ? 'group' : 'img'} aria-label={label} className="slide-svg">
      <rect width={W} height={H} fill={s.bg} />
      {s.items.map((i, k) => i.kind === 'picture' && picture
        ? <g key={k}><clipPath id={`pc${s.index}-${k}`}><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={i.radius} /></clipPath>
            <image href={picture} x={i.x} y={i.y} width={i.w} height={i.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#pc${s.index}-${k})`} /></g>
        : <ItemSvg key={k} i={i} acc={acc} />)}
      {move ? move.groups.map(g => <MoveBox key={g.id} g={g} o={move.moves?.[g.id]} onMove={move.onMove} />) : null}
      {box && box.kind === 'picture' && slot ? <SlotBox box={box} slot={slot} has={!!picture} /> : null}
    </svg>
  );
}

function SlotBox({ box, slot, has }: { box: { x: number; y: number; w: number; h: number; radius: number }; slot: SlotProps; has: boolean }) {
  const ref = useRef<{ x: number; y: number; k: number; moved: boolean } | null>(null);
  return (
    <g>
      {!has ? <text x={box.x + box.w / 2} y={box.y + box.h / 2} textAnchor="middle" fontSize={26} fill="currentColor" opacity={0.7} className="slot-hint">{slot.hint}</text> : null}
      <rect data-slot="picture" x={box.x} y={box.y} width={box.w} height={box.h} rx={box.radius} fill="transparent" role="button" tabIndex={0} aria-label={slot.label}
        onPointerDown={e => { const r = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect(); ref.current = { x: e.clientX, y: e.clientY, k: W / Math.max(1, r.width), moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={e => { const start = ref.current; if (!start || !has) return; const dx = (e.clientX - start.x) * start.k, dy = (e.clientY - start.y) * start.k;
          if (!start.moved && Math.hypot(dx, dy) < 6) return; start.moved = true; slot.onMove(-dx / box.w, -dy / box.h); start.x = e.clientX; start.y = e.clientY; }}
        onPointerUp={() => { const st = ref.current; ref.current = null; if (!st) return; if (st.moved) slot.onMoved(); else slot.onPick(); }}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); slot.onPick(); return; }
          const d = ({ ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] } as Record<string, [number, number]>)[e.key];
          if (d && has) { e.preventDefault(); slot.onMove(d[0], d[1]); slot.onMoved(); }
        }} />
    </g>
  );
}

const KINDS = { text: 'text', box: 'box', table: 'table', chart: 'chart' } as const;

function MoveBox({ g, o, onMove }: { g: Group; o?: { dx: number; dy: number }; onMove: MoveProps['onMove'] }) {
  const ref = useRef<{ x: number; y: number; k: number } | null>(null);
  const dx = o?.dx ?? 0, dy = o?.dy ?? 0;
  return (
    <rect data-move={g.kind} x={g.x + dx - 6} y={g.y + dy - 6} width={g.w + 12} height={g.h + 12} rx={8} role="button" tabIndex={0}
      aria-label={`Move ${KINDS[g.kind]} "${g.label}": drag, or use the arrow keys (Shift for bigger steps)`}
      onPointerDown={e => { const r = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect(); ref.current = { x: e.clientX, y: e.clientY, k: W / Math.max(1, r.width) }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { const st = ref.current; if (!st) return; const mx = (e.clientX - st.x) * st.k, my = (e.clientY - st.y) * st.k;
        if (Math.abs(mx) < 1 && Math.abs(my) < 1) return; onMove(g, mx, my); st.x = e.clientX; st.y = e.clientY; }}
      onPointerUp={() => { ref.current = null; }}
      onPointerCancel={() => { ref.current = null; }}
      onKeyDown={e => {
        const step = e.shiftKey ? 40 : 8;
        const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
        if (d) { e.preventDefault(); onMove(g, d[0], d[1]); }
      }} />
  );
}
