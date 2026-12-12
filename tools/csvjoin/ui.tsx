'use client';
import { useMemo, useState } from 'react';
import CsvBox from '@/components/ui/CsvBox';
import Seg from '@/components/ui/Seg';
import TablePreview from '@/components/ui/TablePreview';
import ToolHead from '@/components/ui/ToolHead';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { rowsToCsv, SAMPLE_CUST, SAMPLE_ORD } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { joinRows, pickKey, type JoinType } from './tool';

export default function CsvJoin({ name }: { name: string }) {
  const [main, setMain] = useState(SAMPLE_CUST);
  const [lookup, setLookup] = useState(SAMPLE_ORD);
  const [pickL, setPickL] = useState('');
  const [pickR, setPickR] = useState('');
  const [type, setType] = useState<JoinType>('left');
  const L = useMemo(() => rowsOf(main), [main]), R = useMemo(() => rowsOf(lookup), [lookup]);
  const hl = L[0] ?? [], hr = R[0] ?? [];
  const keyL = pickKey(hl, hr, pickL), keyR = pickKey(hr, hl, pickR);
  const r = useMemo(() => {
    if (!hl.length || !hr.length) return null;
    try { return { j: joinRows(L, R, type, keyL, keyR) }; } catch (e) { return { err: errorText(e) }; }
  }, [L, R, type, keyL, keyR, hl.length, hr.length]);
  const csv = r?.j ? rowsToCsv(r.j.rows) : '';
  const box = (k: 'L' | 'R') => (
    <div className="card">
      {k === 'L' ? <CsvBox id="jL" label="Main file" value={main} onChange={setMain} /> : <CsvBox id="jR" label="Lookup file" value={lookup} onChange={setLookup} />}
      <label htmlFor={`k${k}`} className="mt10">Key column</label>
      <select id={`k${k}`} className="field" value={k === 'L' ? keyL : keyR} onChange={e => (k === 'L' ? setPickL : setPickR)(e.target.value)}>
        {(k === 'L' ? hl : hr).map((c, i) => <option key={i} value={c}>{c}</option>)}
      </select>
    </div>
  );

  return (
    <div className="page">
      <ToolHead name={name} sub="Bring columns from one file into another wherever a key matches, like VLOOKUP or a SQL join." />
      <div className="two">{box('L')}{box('R')}</div>
      <div className="card mt16">
        <div className="spread">
          <Seg label="Which rows" value={type} onChange={setType} options={[['left', 'Keep all main rows'], ['inner', 'Only matches'], ['anti', 'Only unmatched']] as const} />
          <div className="row">
            <button type="button" className="btn" disabled={!csv} onClick={() => void copyText(csv)}>Copy</button>
            <button type="button" className="btn p" disabled={!csv} onClick={() => saveFile('joined.csv', new Blob([csv], { type: 'text/csv' }))}>Save CSV</button>
          </div>
        </div>
        {r?.j && (
          <div className="stats mt14">
            {([['Main rows', r.j.main], ['Matched', r.j.matched], ['Unmatched', r.j.unmatched], ['Result rows', r.j.result]] as const).map(([k, v]) => <div className="stat" key={k}><span>{k}</span><b>{v.toLocaleString('en')}</b></div>)}
          </div>
        )}
        <div className="mt14">
          {!r ? <p className="sub">Add both files.</p> : r.err ? <div className="msg err" role="alert">{r.err}</div> : <TablePreview rows={r.j!.rows} label="Joined table" />}
        </div>
      </div>
    </div>
  );
}
