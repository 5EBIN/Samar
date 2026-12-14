'use client';
import { useEffect, useMemo, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import FileList from '@/components/ui/FileList';
import Msg, { type MsgState } from '@/components/ui/Msg';
import TablePreview from '@/components/ui/TablePreview';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { saveFile } from '@/core/save';
import { rowsToCsv } from '@/lib/csv';
import { accepts } from '../types';
import { leftOut } from '@/core/left-out';
import { addFiles, csvmerge, mergeCsv, sampleFiles } from './tool';

const asFiles = () => sampleFiles().map(([n, t]) => new File([t], n, { type: 'text/csv' }));

export default function MergeCsv({ name }: { name: string }) {
  // The sample renders on the server, so nothing moves when the page starts (vitals gate, 12-14).
  const [files, setFiles] = useState<File[]>(asFiles);
  /** True while the list holds the sample files: your first files replace them (Sebin, 2026-12-13). */
  const [isSample, setIsSample] = useState(true);
  const [texts, setTexts] = useState<[string, string][]>(() => sampleFiles());
  const [opts, setOpts] = useState({ source: true, dedupe: false });
  const [msg, setMsg] = useState<MsgState>(null);
  const [left, setLeft] = useState<MsgState>(null);
  useEffect(() => { const f = takeHandFile(['.csv', 'text/csv']); if (f) { setFiles([f]); setIsSample(false); } }, []);
  useEffect(() => {
    let live = true;
    const total = files.reduce((s, f) => s + f.size, 0);
    if (total > csvmerge.limits.maxBytes) { setMsg({ kind: 'err', text: 'Over 50 MB in total: merge fewer files at a time.' }); return; }
    Promise.all(files.map(async f => [f.name, await f.text()] as [string, string]))
      .then(t => { if (live) { setTexts(t); setMsg(null); } }, e => { if (live) setMsg({ kind: 'err', text: errorText(e) }); });
    return () => { live = false; };
  }, [files]);
  const m = useMemo(() => mergeCsv(texts, opts), [texts, opts]);
  const box = (k: keyof typeof opts, label: string) => (
    <label className="ck"><input type="checkbox" checked={opts[k]} onChange={e => setOpts({ ...opts, [k]: e.target.checked })} /> {label}</label>
  );
  const stat = (k: string, v: number) => <div className="stat"><span>{k}</span><b>{v.toLocaleString('en')}</b></div>;

  return (
    <div className="page">
      <ToolHead name={name} sub="Monthly exports into one file. Columns are matched by name, so files with extra or reordered columns still line up." />
      <div className="work">
        <div className="card">
          <div className="stats mb14">{stat('Files', files.length)}{stat('Columns', m.columns)}{stat('Rows', m.body)}{stat('Duplicates removed', m.duplicates)}</div>
          {files.length ? <TablePreview rows={m.rows} max={200} label="Merged table" /> : <p className="sub">Add two or more CSV files.</p>}
        </div>
        <div className="card stack">
          <Dropzone accept=".csv,.tsv,text/csv" multiple title="Drop CSV files" hint="or tap to choose several"
            onFiles={fs => { const r = leftOut(fs, (f: File) => accepts(csvmerge.accepts, f), 'a CSV or TSV file'); if (r.keep.length) { setFiles(addFiles(files, isSample, r.keep)); setIsSample(false); } setLeft(r.message ? { kind: 'warn', text: r.message } : null); }} />
          {isSample ? <p className="note m0">These are 3 sample files. Your files replace them.</p> : null}
          <FileList files={files} reorder onChange={setFiles} />
          <Msg m={left} />
          {box('source', 'Add a source file column')}
          {box('dedupe', 'Remove duplicate rows')}
          <div className="row">
            <button type="button" className="btn p" disabled={files.length < 2 || !m.columns} onClick={() => saveFile('merged.csv', new Blob([rowsToCsv(m.rows)], { type: 'text/csv' }))}>Save merged CSV</button>
            <button type="button" className="btn" onClick={() => { setFiles(asFiles()); setIsSample(true); }}>Try 3 sample files</button>
          </div>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
