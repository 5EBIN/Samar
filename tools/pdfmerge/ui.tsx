'use client';
import { useEffect, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import FileList from '@/components/ui/FileList';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { runEngine } from '@/core/engine-client';
import { saveFile } from '@/core/save';
import { accepts } from '../types';
import { leftOut } from '@/core/left-out';
import { pdfmerge } from './tool';

const isPdf = (f: File) => accepts(pdfmerge.accepts, f);

export default function MergePdf({ name }: { name: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<'' | 'merge' | 'sample'>('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [left, setLeft] = useState<MsgState>(null);
  useEffect(() => { const f = takeHandFile(pdfmerge.accepts); if (f) setFiles([f]); }, []);

  const merge = async () => {
    setBusy('merge'); setMsg(null);
    try {
      const r = await runTool(pdfmerge, files, {});
      setMsg({ kind: 'ok', text: r.message });
      for (const f of r.files) saveFile(f.name, f.bytes, f.type);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('sample'); setMsg(null);
    try {
      const mk = async (title: string, pages: number, hue: [number, number, number]) =>
        new File([(await runEngine('pdf-lib', { op: 'sample', title, pages, hue })).bytes! as BlobPart], title + '.pdf', { type: 'application/pdf' });
      const add = [await mk('Invoice', 2, [0.15, 0.39, 0.92]), await mk('Receipt', 1, [0.09, 0.64, 0.29])];
      setFiles(fs => [...fs, ...add]);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="Merging PDFs before a deadline? Combine them right here, with no upload and download in between." sub="Drop two or more PDFs, put them in order, merge. Nothing is uploaded." />
      <div className="work">
        <div className="card">
          <Dropzone accept=".pdf,application/pdf" multiple title="Drop PDFs here" hint="or tap to choose several" onFiles={fs => { const r = leftOut(fs, isPdf, 'a PDF'); setFiles(cur => [...cur, ...r.keep]); setLeft(r.message ? { kind: 'warn', text: r.message } : null); }} />
          <FileList files={files} reorder onChange={setFiles} />
          <Msg m={left} />
        </div>
        <div className="card stack">
          <div className="stats">
            <div className="stat"><span>Files</span><b>{files.length}</b></div>
            <div className="stat"><span>Total size</span><b>{kb(files.reduce((s, f) => s + f.size, 0))}</b></div>
          </div>
          <button className="btn p wide" disabled={files.length < 2 || !!busy} onClick={merge}>{busy === 'merge' ? 'Merging…' : 'Merge and save'}</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making samples…' : 'Try with sample files'}</button>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
