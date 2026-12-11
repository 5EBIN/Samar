'use client';
import { useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { compute, explain, fromForm } from './tool';

export default function SampleSize({ name }: { name: string }) {
  const [f, setF] = useState({ confidence: '95', margin: '5', population: '', share: '50', rate: '20', have: '250' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const o = fromForm(f), r = compute(o);
  return (
    <div className="page">
      <ToolHead name={name} sub="For a yes/no or percentage question. Change any value; the answer updates." />
      <div className="work">
        <div className="card">
          <div className="stats" aria-live="polite">
            <div className="stat"><span>Responses needed</span><b>{r.needed.toLocaleString('en')}</b></div>
            <div className="stat"><span>People to invite</span><b>{r.invite.toLocaleString('en')}</b></div>
            <div className="stat"><span>Margin with your sample</span><b>±{r.margin.toFixed(1)}%</b></div>
          </div>
          <p className="sub mt12">{explain(o, r)}</p>
        </div>
        <div className="card stack">
          <div><label htmlFor="szc">Confidence level</label>
            <select id="szc" className="field" value={f.confidence} onChange={set('confidence')}><option value="90">90%</option><option value="95">95%</option><option value="99">99%</option></select></div>
          <div><label htmlFor="sze">Margin of error (± %)</label><input id="sze" type="number" className="field" value={f.margin} min={0.5} max={25} step={0.5} onChange={set('margin')} /></div>
          <div><label htmlFor="szn">Population size <span className="note inl">leave blank if large or unknown</span></label><input id="szn" type="number" className="field" placeholder="e.g. 4,000 customers" min={1} value={f.population} onChange={set('population')} /></div>
          <div><label htmlFor="szp">Expected share (%)</label><input id="szp" type="number" className="field" value={f.share} min={1} max={99} onChange={set('share')} /><p className="note mt4">50% is the safe choice when you don&apos;t know.</p></div>
          <div><label htmlFor="szr">Expected response rate (%)</label><input id="szr" type="number" className="field" value={f.rate} min={1} max={100} onChange={set('rate')} /></div>
          <div><label htmlFor="szs">Responses you already have</label><input id="szs" type="number" className="field" value={f.have} min={1} onChange={set('have')} /></div>
        </div>
      </div>
    </div>
  );
}
