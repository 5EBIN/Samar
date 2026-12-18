'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { baseName } from '@/core/format';
import { putHand, takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import routes from '@/manifest/routes.json';
import { pdftext } from './tool';

type Out = { md: string; pages: number; words: number; hasText: boolean };

export default function PdfToText({ name }: { name: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [out, setOut] = useState<Out | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);

  const load = async (f: File) => {
    setFile(f); setOut(null); setMsg(null); setBusy('Reading…');
    try {
      const r = await runTool(pdftext, [f], {}, p => setBusy(`Reading… ${Math.round(p * 100)}%`));
      setOut({ md: new TextDecoder().decode(r.files[0]!.bytes), pages: r.stats!.pages!, words: r.stats!.words!, hasText: !!r.stats!.hasText });
      setMsg(r.kind === 'warn' ? { kind: 'warn', text: r.message } : null);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  useEffect(() => { const f = takeHandFile(pdftext.accepts); if (f) void load(f); }, []);
  const sample = async () => {
    setBusy('Making sample…'); setMsg(null);
    try {
      const r = await runEngine('pdf-lib', { op: 'sample', title: 'Lecture notes', pages: 2, hue: [0.09, 0.64, 0.29] });
      setBusy('');
      await load(new File([r.bytes! as BlobPart], 'Lecture notes.pdf', { type: 'application/pdf' }));
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); setBusy(''); }
  };
  const text = out?.hasText ? out.md : '';

  return (
    <div className="page">
      <ToolHead name={name} hook="Need the text out of a PDF before a deadline? Extract it here, with no upload queue." sub="Extract the text layer page by page, then copy it, save it as Markdown or send it to the token counter." />
      <div className="work">
        <div className="card">
          <div className="spread">
            <h3 className="m0">Text</h3>
            <div className="row">
              <button className="btn sm" disabled={!text} onClick={() => void copyText(text)}>Copy</button>
              <button className="btn sm" disabled={!text} onClick={() => { putHand({ text }); router.push(routes.tokens); }}>Count tokens</button>
              <button className="btn sm" disabled={!text || !file} onClick={() => file && saveFile(baseName(file.name) + '.md', new Blob([text], { type: 'text/markdown' }))}>Save .md</button>
            </div>
          </div>
          <div className="out tall mt10" aria-live="polite" tabIndex={0}>{busy.startsWith('Reading') ? busy : out ? (out.hasText ? out.md : 'No text layer found.') : 'Drop a PDF to see its text here.'}</div>
        </div>
        <div className="card stack">
          <Dropzone accept=".pdf,application/pdf" title={file ? file.name : 'Drop a PDF'} hint={file ? 'drop another to replace' : 'or tap to choose'} onFiles={fs => void load(fs[0]!)} />
          <div className="stats">
            <div className="stat"><span>Pages</span><b>{out ? out.pages : '–'}</b></div>
            <div className="stat"><span>Words</span><b>{out ? out.words.toLocaleString() : '–'}</b></div>
          </div>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'Making sample…' ? busy : 'Try a sample PDF'}</button>
          <Msg m={msg} />
          {out && !out.hasText && file && <button className="btn wide" onClick={() => { putHand({ file }); router.push(routes.ocr); }}>Read it with OCR</button>}
        </div>
      </div>
    </div>
  );
}
