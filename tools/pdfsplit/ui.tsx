'use client';
import { useEffect, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { runEngine } from '@/core/engine-client';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { parseRange, pdfsplit } from './tool';

export default function SplitPdf({ name }: { name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [n, setN] = useState(0);
  const [pages, setPages] = useState('1-2');
  const [busy, setBusy] = useState<'' | 'go' | 'sample'>('');
  const [msg, setMsg] = useState<MsgState>(null);

  const load = async (f: File) => {
    setMsg(null);
    try {
      const { pageCount } = await runEngine('pdf-lib', { op: 'count', pdf: await f.arrayBuffer() });
      setFile(f); setN(pageCount);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => { const f = takeHandFile(pdfsplit.accepts); if (f) void load(f); }, []);

  const selected = n ? parseRange(pages, n).length : 0;
  const go = async () => {
    if (!file) return;
    setBusy('go'); setMsg(null);
    try {
      const r = await runTool(pdfsplit, [file], { pages });
      setMsg({ kind: 'ok', text: r.message });
      for (const f of r.files) saveFile(f.name, f.bytes, f.type);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('sample');
    try {
      const r = await runEngine('pdf-lib', { op: 'sample', title: 'Report', pages: 5, hue: [0.4, 0.2, 0.7] });
      await load(new File([r.bytes! as BlobPart], 'Report.pdf', { type: 'application/pdf' }));
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="Only need a few pages before the cut-off? Split them out of the PDF here, with nothing to upload first." sub="Choose pages like 1-3, 5 and save them as a new PDF." />
      <div className="work">
        <div className="card">
          <Dropzone accept=".pdf,application/pdf" title={file ? file.name : 'Drop a PDF here'}
            hint={file ? `${n} pages · ${kb(file.size)} · drop another to replace` : 'or tap to choose'} onFiles={fs => void load(fs[0]!)} />
        </div>
        <div className="card stack">
          <div className="stats">
            <div className="stat"><span>Pages in file</span><b>{n || '–'}</b></div>
            <div className="stat"><span>Selected</span><b>{n ? selected : '–'}</b></div>
          </div>
          <div><label htmlFor="split-pages">Pages</label><input id="split-pages" className="field" value={pages} placeholder="e.g. 1-3, 5" onChange={e => setPages(e.target.value)} /></div>
          <button className="btn p wide" disabled={!selected || !!busy} onClick={go}>{busy === 'go' ? 'Extracting…' : 'Extract and save'}</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making sample…' : 'Try a sample PDF'}</button>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
