'use client';
import { useEffect, useMemo, useState } from 'react';
import Seg from '@/components/ui/Seg';
import TablePreview from '@/components/ui/TablePreview';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { rowsToCsv, SAMPLE_CUST } from '@/lib/csv';
import { csvToJson, jsoncsv, jsonToRows, SAMPLE_JSON } from './tool';

type Mode = 'j2c' | 'c2j';

export default function JsonCsv({ name }: { name: string }) {
  const [mode, setMode] = useState<Mode>('j2c');
  const [text, setText] = useState(SAMPLE_JSON);
  const [detect, setDetect] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    const f = takeHandFile(['.json', 'application/json']);
    if (f) { if (f.size > jsoncsv.limits.maxBytes) setLoadErr('Over 50 MB: too large for this tab.'); else void f.text().then(setText, e => setLoadErr(errorText(e))); }
  }, []);
  const r = useMemo(() => {
    try { return mode === 'j2c' ? { rows: jsonToRows(text) } : { json: csvToJson(text, detect) }; }
    catch (e) { return { err: errorText(e) }; }
  }, [mode, text, detect]);
  const out = r.rows ? rowsToCsv(r.rows) : r.json ?? '';
  const switchTo = (m: Mode) => { setMode(m); setText(m === 'j2c' ? SAMPLE_JSON : SAMPLE_CUST); setLoadErr(''); };

  return (
    <div className="page">
      <ToolHead name={name} sub="Nested objects become dotted columns like address.city; lists of values are joined with semicolons." />
      <div className="mb14"><Seg label="Direction" value={mode} options={[['j2c', 'JSON → CSV'], ['c2j', 'CSV → JSON']]} onChange={switchTo} /></div>
      <div className="two">
        <div className="card">
          <label htmlFor="ji2">{mode === 'j2c' ? 'JSON' : 'CSV'}</label>
          <textarea id="ji2" className="mono ta300" spellCheck={false} value={text} onChange={e => { setText(e.target.value); setLoadErr(''); }} />
          {(loadErr || r.err) && <div className="msg err mt10" role="alert">{loadErr || r.err}</div>}
        </div>
        <div className="card">
          <div className="spread">
            <h3 className="m0">Result</h3>
            <div className="row">
              {mode === 'c2j' && <label className="ck m0"><input type="checkbox" checked={detect} onChange={e => setDetect(e.target.checked)} /> Detect numbers</label>}
              <button type="button" className="btn sm" disabled={!out} onClick={() => void copyText(out)}>Copy</button>
              <button type="button" className="btn sm p" disabled={!out} onClick={() => saveFile(mode === 'j2c' ? 'data.csv' : 'data.json', new Blob([out], { type: mode === 'j2c' ? 'text/csv' : 'application/json' }))}>Save</button>
            </div>
          </div>
          <div className="mt10">{r.rows ? <TablePreview rows={r.rows} label="CSV result" /> : r.json ? <div role="region" className="out" aria-label="JSON result" tabIndex={0}>{r.json}</div> : null}</div>
        </div>
      </div>
    </div>
  );
}
