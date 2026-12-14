'use client';
import { useEffect, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { copyText } from '@/core/save';
import { iso, localInput, parseStamp, relative, zoneRows } from './tool';

export default function TimeTool({ name }: { name: string }) {
  const [d, setD] = useState<Date | null>(null);
  const [stamp, setStamp] = useState('');
  const [local, setLocal] = useState('');
  const set = (x: Date | null, from?: 'u' | 'd') => {
    setD(x);
    if (!x) return;
    if (from !== 'u') setStamp(String(Math.floor(x.getTime() / 1000)));
    if (from !== 'd') setLocal(localInput(x));
  };
  useEffect(() => set(new Date()), []);
  const ok = d && !Number.isNaN(d.getTime()) ? d : null;
  // Before the page starts there is no clock to read: the server renders the same card with dashes, so nothing moves
  // when the time arrives (vitals gate, 12-14).
  const rows = ok ? zoneRows(ok) : d ? [] : zoneRows(new Date(0)).map(([n]) => [n, '—'] as const);

  return (
    <div className="page">
      <ToolHead name={name} sub="Unix seconds or milliseconds to readable dates, and back, across the time zones you work in." />
      <div className="work">
        <div className="card">
          <h2>{ok ? `${iso(ok)} · ${relative(ok)}` : d ? 'Not a valid date' : 'Reading your clock…'}</h2>
          <div className="scroll">
            <table aria-label="Time zones">
              <thead><tr><th>Zone</th><th>Date and time</th></tr></thead>
              <tbody>{rows.map(([n, t]) => <tr key={n}><td><b>{n}</b></td><td className="mono">{t}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
        <div className="card stack">
          <div><label htmlFor="tu">Unix timestamp</label><input id="tu" className="field mono" inputMode="numeric" value={stamp} onChange={e => { setStamp(e.target.value); set(parseStamp(e.target.value) ?? new Date(NaN), 'u'); }} /></div>
          <div><label htmlFor="td">Or pick a date (your time)</label><input id="td" type="datetime-local" className="field" value={local} onChange={e => { setLocal(e.target.value); set(e.target.value ? new Date(e.target.value) : new Date(NaN), 'd'); }} /></div>
          <div className="row">
            <button type="button" className="btn p" onClick={() => set(new Date())}>Now</button>
            <button type="button" className="btn" disabled={!ok} onClick={() => ok && void copyText(ok.toISOString())}>Copy ISO</button>
          </div>
          <div className="stats">
            <div className="stat"><span>Seconds</span><b className="mono f18">{ok ? Math.floor(ok.getTime() / 1000) : d ? '' : '—'}</b></div>
            <div className="stat"><span>Milliseconds</span><b className="mono f18">{ok ? ok.getTime() : d ? '' : '—'}</b></div>
          </div>
        </div>
      </div>
    </div>
  );
}
