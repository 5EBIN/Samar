'use client';
import { useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { baseName, kb } from '@/core/format';
import { runEngine } from '@/core/engine-client';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { saveFile } from '@/core/save';
import { sampleOrders } from '@/lib/csv';
import { textChunks } from '@/lib/csv-stream';
import { MAX_STREAM_BYTES, MAX_ZIP_BYTES, partNames, splitCsv, type Split } from './tool';

const SHOW = 200;
const sample = () => new File([sampleOrders(2500)], 'orders-sample.csv', { type: 'text/csv' });

export default function SplitCsv({ name }: { name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'n' | 'col'>('n');
  const [n, setN] = useState(1000);
  const [col, setCol] = useState('');
  const [res, setRes] = useState<Split | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [zipping, setZipping] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => { setFile(takeHandFile(['.csv', '.tsv', 'text/csv']) ?? sample()); }, []);
  useEffect(() => {
    if (!file) return;
    if (file.size > MAX_STREAM_BYTES) { setMsg({ kind: 'err', text: 'This file is over 8 GB, which is more than a browser tab can split.' }); return; }
    ctl.current?.abort();
    const c = new AbortController(); ctl.current = c;
    const t = setTimeout(async () => {
      setMsg(null); setBusy(0);
      try {
        const r = await splitCsv(textChunks(file.stream(), c.signal), mode === 'n' ? { mode, n: Math.max(1, n || 1000) } : { mode, col }, rows => setBusy(rows));
        if (c.signal.aborted) return;
        setRes(r);
        if (!col && r.header.length) setCol(r.header.includes('region') ? 'region' : r.header[0]!);
      } catch (e) { if (!c.signal.aborted) setMsg({ kind: 'err', text: errorText(e) }); }
      if (!c.signal.aborted) setBusy(null);
    }, 250);
    return () => { clearTimeout(t); c.abort(); };
  }, [file, mode, n, col]);

  const waitingSample = !res && !msg && (!file || file.name === 'orders-sample.csv') && mode === 'n' && n === 1000;
  const names = res ? partNames(file?.name ?? 'parts', res.parts) : [];
  const total = res ? res.parts.reduce((s, p) => s + p.blob.size, 0) : 0;
  const zipAll = async () => {
    if (!res) return;
    setZipping(true); setMsg(null);
    try {
      const files: Record<string, Uint8Array> = {};
      for (const [i, p] of res.parts.entries()) files[names[i]!] = new Uint8Array(await p.blob.arrayBuffer());
      const z = await runEngine('fflate', { op: 'zip', files, level: 6 });
      saveFile(`${baseName(file!.name)}-parts.zip`, z.bytes!, 'application/zip');
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setZipping(false);
  };

  return (
    <div className="page">
      <ToolHead name={name} sub="For “file too large” errors and import limits. Every part keeps the header row." />
      <div className="work">
        <div className="card">
          <h3>{res ? `${res.parts.length.toLocaleString('en')} ${res.parts.length === 1 ? 'part' : 'parts'}` : 'Parts'}</h3>
          {busy !== null && file && file.size > 20 * 1048576 ? <p className="note mt6" role="status">Reading: {busy.toLocaleString('en')} rows so far…</p> : null}
          {res && res.parts.length ? (
            <div className="files" aria-label="Parts">
              {res.parts.slice(0, SHOW).map((p, i) => (
                <div className="fl" key={names[i]}>
                  <span>{names[i]}</span><em>{p.rows.toLocaleString('en')} rows</em>
                  <button type="button" className="btn sm" aria-label={`Save ${names[i]}`} onClick={() => saveFile(names[i]!, p.blob, 'text/csv')}>Save</button>
                </div>
              ))}
              {res.parts.length > SHOW && <p className="note">Showing {SHOW} of {res.parts.length.toLocaleString('en')} parts; Save all as ZIP has every part.</p>}
            </div>
          ) : waitingSample ? (
            // The sample (2,500 rows) is split once the page's scripts run; until then its parts keep their place.
            <div className="files" aria-hidden="true">
              {[1, 2, 3].map(i => <div className="fl" key={i}><span>Part {i}</span><em>… rows</em><button type="button" className="btn sm" disabled tabIndex={-1}>Save</button></div>)}
            </div>
          ) : busy === null ? <p className="sub">Drop a CSV to split it.</p> : null}
        </div>
        <div className="card stack">
          <Dropzone accept=".csv,.tsv,text/csv" title={file && file.name !== 'orders-sample.csv' ? file.name : 'Drop a CSV'} hint={file ? 'drop another to replace' : 'or tap to choose'}
            onFiles={fs => { setCol(''); setRes(null); setFile(fs[0]!); }} />
          <div className="stats">
            <div className="stat"><span>Rows</span><b>{(res?.rows ?? 0).toLocaleString('en')}</b></div>
            <div className="stat"><span>Columns</span><b>{res?.header.length ?? 0}</b></div>
          </div>
          <div><span className="lbl">Split</span><Seg label="Split" value={mode} onChange={setMode} options={[['n', 'Every N rows'], ['col', 'By column value']] as const} /></div>
          {mode === 'n'
            ? <div><label className="lbl" htmlFor="spN">Rows per part</label><input id="spN" className="field" type="number" min={1} value={n} onChange={e => setN(Math.floor(+e.target.value))} /></div>
            : <div><label className="lbl" htmlFor="spC">Column</label><select id="spC" className="field" value={col} onChange={e => setCol(e.target.value)}>{(res?.header ?? []).map(h => <option key={h}>{h}</option>)}</select></div>}
          <div className="row">
            <button type="button" className="btn p" disabled={!res?.parts.length || zipping || total > MAX_ZIP_BYTES} onClick={zipAll}>{zipping ? 'Zipping…' : 'Save all as ZIP'}</button>
            <button type="button" className="btn" onClick={() => { setCol(''); setRes(null); setFile(sample()); }}>Use a 2,500-row sample</button>
          </div>
          {total > MAX_ZIP_BYTES && <p className="note">The parts come to {kb(total)}, too much to zip in a browser tab. Save the parts one at a time.</p>}
          <Msg m={msg} />
        </div>
      </div>
      <p className="note">The file is read in pieces, so even very large CSVs split without loading whole. Nothing is uploaded.</p>
    </div>
  );
}
