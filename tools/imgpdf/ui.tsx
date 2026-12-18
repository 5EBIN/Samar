'use client';
import { useEffect, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import FileList from '@/components/ui/FileList';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { accepts } from '../types';
import { leftOut } from '@/core/left-out';
import { imgpdf, type Options } from './tool';

const isImage = (f: File) => accepts(imgpdf.accepts, f);

export default function ImagesToPdf({ name }: { name: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [pageSize, setPageSize] = useState<Options['pageSize']>('a4');
  const [margin, setMargin] = useState<Options['margin']>(24);
  const [busy, setBusy] = useState<'' | 'make' | 'sample'>('');
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<MsgState>(null);
  const [left, setLeft] = useState<MsgState>(null);
  useEffect(() => { const f = takeHandFile(imgpdf.accepts); if (f) setFiles([f]); }, []);

  const make = async () => {
    setBusy('make'); setMsg(null); setProgress(0);
    try {
      const r = await runTool(imgpdf, files, { pageSize, margin }, setProgress);
      setMsg({ kind: 'ok', text: r.message });
      for (const f of r.files) saveFile(f.name, f.bytes, f.type);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('sample'); setMsg(null);
    try {
      const img = await runEngine('canvas', { op: 'sampleImage' });
      setFiles(fs => [...fs, new File([img.bytes! as BlobPart], 'sample.png', { type: 'image/png' })]);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="Photos of a form due today? Turn them into one PDF on your own device, without uploading them." sub="Drop photos, set the order and page size, save one PDF." />
      <div className="work">
        <div className="card">
          <Dropzone accept="image/*" multiple title="Drop images here" hint="JPG, PNG or WebP" onFiles={fs => { const r = leftOut(fs, isImage, 'an image'); setFiles(cur => [...cur, ...r.keep]); setLeft(r.message ? { kind: 'warn', text: r.message } : null); }} />
          <FileList files={files} reorder onChange={setFiles} />
          <Msg m={left} />
        </div>
        <div className="card stack">
          <div><label htmlFor="ips">Page size</label>
            <select id="ips" className="field" value={pageSize} onChange={e => setPageSize(e.target.value as Options['pageSize'])}>
              <option value="a4">A4</option><option value="letter">Letter</option><option value="fit">Fit each image</option></select></div>
          <div><label htmlFor="imr">Margin</label>
            <select id="imr" className="field" value={margin} onChange={e => setMargin(+e.target.value as Options['margin'])}>
              <option value={0}>None</option><option value={24}>Small</option><option value={48}>Large</option></select></div>
          <button className="btn p wide" disabled={!files.length || !!busy} onClick={make}>{busy === 'make' ? `Building… ${Math.round(progress * 100)}%` : 'Create PDF'}</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making sample…' : 'Try with a sample image'}</button>
          <p className="note">Each image is redrawn as a JPEG on white, which also removes its location and camera details.</p>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
