'use client';
import { useDeferredValue, useMemo, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { errorText } from '@/core/run';
import { count, diffLines, SAMPLE_A, SAMPLE_B } from './tool';

const SHOW = 5000;

export default function DiffChecker({ name }: { name: string }) {
  const [a, setA] = useState(SAMPLE_A);
  const [b, setB] = useState(SAMPLE_B);
  const [ws, setWs] = useState(false);
  const [only, setOnly] = useState(false);
  const da = useDeferredValue(a), db = useDeferredValue(b);
  const r = useMemo(() => {
    try { const d = diffLines(da, db, ws); return { d, c: count(d) }; } catch (e) { return { err: errorText(e) }; }
  }, [da, db, ws]);
  const lines = r.d ? (only ? r.d.filter(l => l[0] !== ' ') : r.d) : [];

  return (
    <div className="page">
      <ToolHead name={name} sub="Line-by-line differences for code, prompts or documents." />
      <div className="two">
        <div className="card"><label htmlFor="da">Original</label><textarea id="da" className="mono" spellCheck={false} value={a} onChange={e => setA(e.target.value)} /></div>
        <div className="card"><label htmlFor="db">Changed</label><textarea id="db" className="mono" spellCheck={false} value={b} onChange={e => setB(e.target.value)} /></div>
      </div>
      <div className="card mt16">
        <div className="spread">
          <h3 className="m0">Differences</h3>
          <div className="row">
            {r.c && <><span className="pill ok">+{r.c.added} added</span><span className="pill bad">−{r.c.removed} removed</span></>}
            <label className="ck m0"><input type="checkbox" checked={ws} onChange={e => setWs(e.target.checked)} /> Ignore spacing</label>
            <label className="ck m0"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Changes only</label>
          </div>
        </div>
        {r.err ? <div className="msg err mt10" role="alert">{r.err}</div> : (
          <div className="out mt10" role="region" aria-label="Differences" tabIndex={0}>
            {r.c && !r.c.added && !r.c.removed ? 'No differences.' : lines.slice(0, SHOW).map(([k, l], i) => (k === ' ' ? <span key={i}>{'  ' + l + '\n'}</span> : <span key={i} className={k === '+' ? 'add' : 'del'}>{k} {l}</span>))}
          </div>
        )}
        {lines.length > SHOW && <p className="note mt6">Showing the first {SHOW.toLocaleString('en')} of {lines.length.toLocaleString('en')} lines.</p>}
      </div>
    </div>
  );
}
