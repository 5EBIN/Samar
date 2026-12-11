'use client';
import { useLayoutEffect, useRef } from 'react';
export type Part = { percent: number; tone: 'ok' | 'mid' | 'bad'; label: string };
/** The demo's stacked bar (SV.bar). Widths are set through the DOM, so no style attribute is rendered. */
export default function StackBar({ parts, label }: { parts: Part[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = parts.filter(p => p.percent > 0);
  useLayoutEffect(() => {
    const kids = ref.current?.children;
    if (kids) shown.forEach((p, i) => { (kids[i] as HTMLElement).style.width = Math.min(100, p.percent) + '%'; });
  });
  const text = parts.filter(p => p.label).map(p => `${p.label} ${Math.round(p.percent)}%`).join(', ');
  return <div ref={ref} className="sbar" role="img" aria-label={`${label}: ${text}`}>{shown.map((p, i) => <i key={i} className={p.tone} title={p.label} />)}</div>;
}
