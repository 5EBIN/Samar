'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { clampPage, pdfsign, placement, type Options } from './tool';

const W = 600, H = 180, INK = '#0B1220';

/** The signature as a 600×180 canvas: the pad itself, or the typed name drawn in the serif font. */
function sigCanvas(mode: 'draw' | 'type', pad: HTMLCanvasElement, text: string): HTMLCanvasElement {
  if (mode === 'draw') return pad;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d')!;
  x.fillStyle = INK; x.font = 'italic 64px "DM Serif Display", Georgia, serif'; x.textBaseline = 'middle';
  x.fillText(text, 20, 95);
  return c;
}
const pngOf = (c: HTMLCanvasElement) => new Promise<Uint8Array>((ok, no) =>
  c.toBlob(b => (b ? b.arrayBuffer().then(a => ok(new Uint8Array(a)), no) : no(new Error('Could not read the signature.'))), 'image/png'));

export default function SignPdf({ name }: { name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(0);
  const [mode, setMode] = useState<'draw' | 'type'>('draw');
  const [dirty, setDirty] = useState(false);
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [position, setPosition] = useState<Options['position']>('br');
  const [busy, setBusy] = useState<'' | 'sign' | 'sample'>('');
  const [msg, setMsg] = useState<MsgState>(null);
  const pad = useRef<HTMLCanvasElement>(null), pv = useRef<HTMLCanvasElement>(null), drawing = useRef(false), seq = useRef(0);
  const ready = !!file && (mode === 'draw' ? dirty : !!text.trim());

  useEffect(() => { const x = pad.current?.getContext('2d'); if (x) { x.lineWidth = 3; x.lineCap = 'round'; x.strokeStyle = INK; } }, []);
  const pt = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const c = e.currentTarget, r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
  };

  /** Renders the chosen page with the signature where it will go. */
  const preview = useCallback(async () => {
    const c = pv.current;
    if (!file || !c || !pad.current) return;
    const my = ++seq.current;
    try {
      const n = clampPage(page, pages);
      const r = await runEngine('pdfjs', { op: 'render', pdf: await file.arrayBuffer(), scale: 1, type: 'image/png', pages: [n] });
      const pg = r.pages![0]!;
      const img = await createImageBitmap(new Blob([pg.bytes as BlobPart], { type: 'image/png' }));
      if (my !== seq.current) { img.close(); return; }
      c.width = pg.width; c.height = pg.height;
      const x = c.getContext('2d')!;
      x.drawImage(img, 0, 0); img.close();
      if (ready) {
        const s = sigCanvas(mode, pad.current, text), b = placement(pg.width, s.width, s.height, position);
        x.drawImage(s, b.x, pg.height - b.height - b.y, b.width, b.height);
      }
    } catch { /* the preview is a help, not required */ }
  }, [file, page, pages, ready, mode, text, position]);
  useEffect(() => { void preview(); }, [preview]);

  const load = async (f: File) => {
    setMsg(null);
    try {
      const info = await runEngine('pdf-lib', { op: 'info', pdf: await f.arrayBuffer() });
      setFile(f); setPages(info.pageCount); setPage(1);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => { const f = takeHandFile(pdfsign.accepts); if (f) void load(f); }, []);

  const clear = () => { const c = pad.current; c?.getContext('2d')!.clearRect(0, 0, c.width, c.height); setDirty(false); setText(''); };
  const sign = async () => {
    if (!file || !pad.current) return;
    setBusy('sign'); setMsg(null);
    try {
      const s = sigCanvas(mode, pad.current, text);
      const r = await runTool(pdfsign, [file], { page, position, signature: { png: await pngOf(s), width: s.width, height: s.height } });
      setMsg({ kind: 'ok', text: r.message });
      for (const f of r.files) saveFile(f.name, f.bytes, f.type);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('sample');
    try {
      const r = await runEngine('pdf-lib', { op: 'sample', title: 'Agreement', pages: 2, hue: [0.15, 0.39, 0.92] });
      await load(new File([r.bytes! as BlobPart], 'Agreement.pdf', { type: 'application/pdf' }));
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="A form to sign and send back today? Sign the PDF here, and it never goes to a server." sub="Draw or type your signature, choose the page and corner, save. The signature never leaves this tab." />
      <div className="work">
        <div className="card">
          <Dropzone accept=".pdf,application/pdf" title={file ? file.name : 'Drop a PDF to sign'} hint={file ? `${pages} pages · drop another to replace` : 'or tap to choose'} onFiles={fs => fs[0] && void load(fs[0])} />
          <canvas ref={pv} className="sigpv" hidden={!file} aria-label="Preview of the signed page" />
        </div>
        <div className="card stack">
          <div className="spread">
            <Seg label="Signature" value={mode} onChange={setMode} options={[['draw', 'Draw'], ['type', 'Type']]} />
            <button className="btn sm" onClick={clear}>Clear</button>
          </div>
          <canvas ref={pad} className="sig" width={W} height={H} aria-label="Signature pad" hidden={mode !== 'draw'}
            onPointerDown={e => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const x = e.currentTarget.getContext('2d')!; x.beginPath(); x.moveTo(...pt(e)); }}
            onPointerMove={e => { if (!drawing.current) return; const x = e.currentTarget.getContext('2d')!; x.lineTo(...pt(e)); x.stroke(); if (!dirty) setDirty(true); }}
            onPointerUp={() => { drawing.current = false; void preview(); }} />
          <input className="field" placeholder="Type your name" aria-label="Your name" maxLength={80} hidden={mode !== 'type'} value={text} onChange={e => setText(e.target.value)} />
          <div className="two g10">
            <div><label htmlFor="gpg">Page</label><input id="gpg" type="number" className="field" min={1} max={pages || undefined} value={page} onChange={e => setPage(Math.trunc(+e.target.value) || 1)} /></div>
            <div><label htmlFor="gpos">Position</label>
              <select id="gpos" className="field" value={position} onChange={e => setPosition(e.target.value as Options['position'])}>
                <option value="br">Bottom right</option><option value="bl">Bottom left</option><option value="bc">Bottom centre</option></select></div>
          </div>
          <button className="btn p wide" disabled={!ready || !!busy} onClick={sign}>{busy === 'sign' ? 'Signing…' : 'Sign and save'}</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making sample…' : 'Try a sample PDF'}</button>
          <p className="note">This places a picture of your signature on the page. It is not a digital certificate signature.</p>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
