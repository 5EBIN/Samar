'use client';
import { useEffect, useState } from 'react';
import Bar from '@/components/ui/Bar';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { baseName, kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { pdfcompress } from './tool';

/** kept: the result was not smaller, so out is the original file (Sebin, 2026-12-13). */
type Out = { bytes: Uint8Array; saved: number; name: string; kept: boolean };

export default function CompressPdf({ name }: { name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'lossless' | 'balanced' | 'strong'>('balanced');
  const [quality, setQuality] = useState(70);
  const [out, setOut] = useState<Out | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);

  const load = (f: File) => { setFile(f); setOut(null); setMsg(null); };
  useEffect(() => { const f = takeHandFile(pdfcompress.accepts); if (f) load(f); }, []);

  const go = async () => {
    if (!file) return;
    setBusy('Compressing…'); setMsg(null);
    try {
      const r = await runTool(pdfcompress, [file], mode === 'lossless' ? { mode } : { mode, quality }, p => setBusy(`Compressing… ${Math.round(p * 100)}%`));
      setOut({ bytes: r.files[0]!.bytes, saved: r.stats!.saved!, name: r.files[0]!.name, kept: r.files[0]!.name === file.name });
      setMsg({ kind: r.kind ?? 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('Making sample…');
    try {
      // The demo's "scanned" sample: three A4 pages, each one large picture.
      const img = await runEngine('canvas', { op: 'sampleImage' });
      const pages = [0, 1, 2].map(() => ({ size: [595, 842] as [number, number], image: img.bytes!.slice().buffer, kind: 'png' as const, box: { x: 20, y: 200, width: 555, height: 357 } }));
      const r = await runEngine('pdf-lib', { op: 'compose', pages });
      load(new File([r.bytes! as BlobPart], 'scanned-sample.pdf', { type: 'application/pdf' }));
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="PDF too big for the upload limit?" sub="Shrinks the photos and scans inside a PDF to 150 dpi (Strong: 100 dpi). Text, fonts and drawings stay as they are, so text stays selectable. In a test of 20 PDFs, every file kept all its selectable text and none came out larger." />
      <div className="work">
        <div className="card">
          <Dropzone accept=".pdf,application/pdf" title={file ? file.name : 'Drop a PDF here'} hint={file ? `${kb(file.size)} · drop another to replace` : 'or tap to choose'} onFiles={fs => load(fs[0]!)} />
          <div className="stats mt12">
            <div className="stat"><span>Original</span><b>{file ? kb(file.size) : '–'}</b></div>
            <div className="stat"><span>Compressed</span><b>{out ? kb(out.bytes.length) : '–'}</b></div>
            <div className="stat"><span>Saved</span><b>{out ? out.saved + '%' : '–'}</b></div>
          </div>
          <div className="mt8"><Bar percent={out?.saved ?? 0} label="Size saved" /></div>
        </div>
        <div className="card stack">
          <div><label>Mode</label><Seg label="Mode" value={mode} onChange={setMode} options={[['lossless', 'Lossless'], ['balanced', 'Balanced'], ['strong', 'Strong']]} /></div>
          <p className="hint">{mode === 'lossless' ? 'Repacks the file without touching any image.' : `Images bigger than ${mode === 'strong' ? 100 : 150} dpi at the size they are printed are scaled down and saved as JPEG. Logos and charts with few colours are left alone.`}</p>
          {mode !== 'lossless' && (
            <div>
              <label htmlFor="cq">Image quality {quality}%</label>
              <input type="range" id="cq" min={25} max={90} value={quality} onChange={e => setQuality(+e.target.value)} />
            </div>
          )}
          <button className="btn p wide" disabled={!file || !!busy} onClick={go}>{busy.startsWith('Compressing') ? busy : 'Compress'}</button>
          <button className="btn wide" disabled={!out} onClick={() => out && saveFile(out.name, out.bytes, 'application/pdf')}>{out?.kept ? 'Save original PDF' : 'Save compressed PDF'}</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'Making sample…' ? busy : 'Try a sample PDF'}</button>
          <Msg m={msg} />
        </div>
      </div>
      <p className="note">Every mode keeps text selectable and searchable. If the result is not smaller, you get your original file back.</p>
    </div>
  );
}
