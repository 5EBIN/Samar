'use client';
import { useLayoutEffect, useRef } from 'react';
/** Progress bar (the demo's .bar). Width is set through the DOM, not a style attribute, so no inline style is rendered. */
export default function Bar({ percent, label, tone }: { percent: number; label: string; tone?: 'ok' | 'warn' | 'bad' }) {
  const ref = useRef<HTMLElement>(null);
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  useLayoutEffect(() => { if (ref.current) ref.current.style.width = p + '%'; }, [p]);
  return <div className={tone ? `bar ${tone}` : 'bar'} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}><i ref={ref} /></div>;
}
