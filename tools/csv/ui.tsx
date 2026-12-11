'use client';
import { useEffect, useMemo, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import TablePreview from '@/components/ui/TablePreview';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { rowsToCsv } from '@/lib/csv';
import { clean, csv, SAMPLE, toJson } from './tool';

export default function CsvCleaner({ name }: { name: string }) {
  const [raw, setRaw] = useState(SAMPLE);
  const [file, setFile] = useState('');
  const [opts, setOpts] = useState({ trim: true, dedupe: true, empty: true });
  const [msg, setMsg] = useState<MsgState>(null);
  const r = useMemo(() => clean(raw, opts), [raw, opts]);
  const body = Math.max(0, r.rows.length - 1);

  const load = async (f: File) => {
    setMsg(null);
    if (f.size > csv.limits.maxBytes) { setMsg({ kind: 'err', text: 'Over 50 MB: use Split a large CSV.' }); return; }
    try { setRaw(await f.text()); setFile(f.name); } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => { const f = takeHandFile(['.csv', '.tsv', 'text/csv']); if (f) void load(f); }, []);
  const box = (k: keyof typeof opts, label: string) => (
    <label className="ck"><input type="checkbox" checked={opts[k]} onChange={e => setOpts({ ...opts, [k]: e.target.checked })} /> {label}</label>
  );

  return (
    <div className="page">
      <ToolHead name={name} sub="Preview as a table, fix common mess, then save as CSV or JSON." />
      <div className="work">
        <div className="card">
          <div className="spread"><h3 className="m0">{file || 'Preview'}</h3><span className="tag">{body.toLocaleString('en')} rows</span></div>
          <div className="mt10"><TablePreview rows={r.rows} max={200} label="Cleaned table" /></div>
        </div>
        <div className="card stack">
          <Dropzone accept=".csv,.tsv,text/csv" title="Drop a CSV" hint="or tap to choose" onFiles={fs => void load(fs[0]!)} />
          {box('trim', 'Trim spaces')}
          {box('dedupe', 'Remove duplicate rows')}
          {box('empty', 'Remove empty rows')}
          <div className="stats">
            <div className="stat"><span>Removed</span><b>{r.removed.toLocaleString('en')}</b></div>
            <div className="stat"><span>Columns</span><b>{r.rows[0]?.length ?? 0}</b></div>
          </div>
          <div className="row">
            <button type="button" className="btn p" disabled={!r.rows.length} onClick={() => saveFile('clean.csv', new Blob([rowsToCsv(r.rows)], { type: 'text/csv' }))}>Save CSV</button>
            <button type="button" className="btn" disabled={!r.rows.length} onClick={() => saveFile('data.json', new Blob([toJson(r.rows)], { type: 'application/json' }))}>Save JSON</button>
            <button type="button" className="btn" disabled={!r.rows.length} onClick={() => void copyText(toJson(r.rows))}>Copy JSON</button>
          </div>
          <Msg m={msg} />
        </div>
      </div>
      {!file && <p className="note">Sample data has a duplicate row, an empty row and stray spaces.</p>}
    </div>
  );
}
