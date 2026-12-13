'use client';
import { useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import FileList from '@/components/ui/FileList';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { baseName } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { accepts } from '../types';
import { leftOut } from '@/core/left-out';
import { CAPTION, cells, fit, PAGES, pageCount, portfolio, size } from './tool';

type Page = keyof typeof PAGES;
type Per = 1 | 2 | 4;
const isImage = (f: File) => accepts(portfolio.accepts, f);

/** Draws the first content page, as the demo's preview did, at 600 px wide. */
async function drawPreview(c: HTMLCanvasElement, files: File[], page: Page, per: Per, captions: boolean, live: () => boolean) {
  const [W, H] = PAGES[page], s = 600 / W, x = c.getContext('2d');
  if (!x) return;
  c.width = 600; c.height = Math.round(H * s);
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  const cap = captions ? CAPTION : 0;
  for (const [i, q] of cells(W, H, per).entries()) {
    x.strokeStyle = '#CBD5E1'; x.strokeRect(q.x * s, q.y * s, q.w * s, q.h * s);
    const f = files[i];
    if (!f) continue;
    let im: ImageBitmap;
    try { im = await createImageBitmap(f); } catch { continue; }
    if (!live()) { im.close(); return; }
    const b = fit(im.width, im.height, q, cap);
    x.drawImage(im, b.x * s, b.y * s, b.w * s, b.h * s); im.close();
    if (cap) { x.fillStyle = '#475569'; x.font = '11px sans-serif'; x.fillText(baseName(f.name).slice(0, 60), q.x * s, (q.y + q.h) * s - 2); }
  }
}

export default function PortfolioMaker({ name }: { name: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [page, setPage] = useState<Page>('a3l');
  const [per, setPer] = useState<Per>(2);
  const [title, setTitle] = useState('Architecture Portfolio');
  const [author, setAuthor] = useState('');
  const [limit, setLimit] = useState('10');
  const [captions, setCaptions] = useState(true);
  const [out, setOut] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [busy, setBusy] = useState<'' | 'make' | 'sample'>('');
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<MsgState>(null);
  const [left, setLeft] = useState<MsgState>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  // Any change makes the last PDF out of date, so it can't be saved by mistake.
  useEffect(() => { setOut(null); }, [files, page, per, title, author, limit, captions]);
  useEffect(() => {
    let live = true;
    if (canvas.current) void drawPreview(canvas.current, files, page, per, captions, () => live);
    return () => { live = false; };
  }, [files, page, per, captions]);
  useEffect(() => { const f = takeHandFile(portfolio.accepts); if (f) setFiles([f]); }, []);

  const limitMb = Number(limit);
  const limitOk = Number.isFinite(limitMb) && limitMb >= 0.5 && limitMb <= 1000;

  const make = async () => {
    setBusy('make'); setMsg(null); setProgress(0);
    try {
      const r = await runTool(portfolio, files, { page, perPage: per, title, author, limitMb, captions }, setProgress);
      const f = r.files[0]!;
      setOut({ name: f.name, bytes: f.bytes });
      setMsg({ kind: r.kind ?? 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('sample'); setMsg(null);
    try {
      const made: File[] = [];
      for (let i = 0; i < 6; i++) {
        const r = await runEngine('canvas', { op: 'sampleArt', i });
        made.push(new File([r.bytes! as BlobPart], `project-${i + 1}.jpg`, { type: 'image/jpeg' }));
      }
      setFiles(fs => [...fs, ...made]);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} sub="Portals often cap portfolios at a few MB. Drop your images, pick a layout, and the PDF is compressed until it fits." />
      <div className="work">
        <div className="card">
          <canvas ref={canvas} className="pfv" width={600} height={424} aria-label="First page preview" role="img" />
          <div className="stats mt12" role="group" aria-label="Portfolio">
            <div className="stat"><span>Images</span><b>{files.length}</b></div>
            <div className="stat"><span>Pages</span><b>{pageCount(files.length, per)}</b></div>
            <div className="stat"><span>PDF size</span><b>{out ? size(out.bytes.length) : '–'}</b></div>
          </div>
          <Msg m={msg} />
        </div>
        <div className="card stack">
          <Dropzone accept="image/*" multiple title="Drop project images" hint="JPG or PNG, in the order you want" onFiles={fs => { const r = leftOut(fs, isImage, 'an image'); setFiles(cur => [...cur, ...r.keep]); setLeft(r.message ? { kind: 'warn', text: r.message } : null); }} />
          <FileList files={files} reorder onChange={setFiles} />
          <Msg m={left} />
          <div className="two g10">
            <div><label htmlFor="pfp">Page</label>
              <select id="pfp" className="field" value={page} onChange={e => setPage(e.target.value as Page)}>
                <option value="a3l">A3 landscape</option><option value="a4l">A4 landscape</option><option value="a4p">A4 portrait</option></select></div>
            <div><label htmlFor="pfn">Per page</label>
              <select id="pfn" className="field" value={per} onChange={e => setPer(+e.target.value as Per)}>
                <option value={1}>1 image</option><option value={2}>2 images</option><option value={4}>4 images</option></select></div>
          </div>
          <div><label htmlFor="pft">Cover title</label><input id="pft" className="field" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} /></div>
          <div><label htmlFor="pfa">Your name</label><input id="pfa" className="field" value={author} maxLength={200} placeholder="Name on the cover" onChange={e => setAuthor(e.target.value)} /></div>
          <div><label htmlFor="pfmb">Size limit (MB)</label><input id="pfmb" type="number" className="field" value={limit} min={0.5} max={1000} step={0.5} onChange={e => setLimit(e.target.value)} aria-invalid={!limitOk} /></div>
          <label className="ck"><input type="checkbox" checked={captions} onChange={e => setCaptions(e.target.checked)} /> Captions from file names</label>
          <button className="btn p wide" disabled={!files.length || !limitOk || !!busy} onClick={make}>{busy === 'make' ? `Building… ${Math.round(progress * 100)}%` : 'Build PDF'}</button>
          <button className="btn wide" disabled={!out} onClick={() => out && saveFile(out.name, out.bytes, 'application/pdf')}>Save PDF</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making samples…' : 'Try 6 sample images'}</button>
          {!limitOk && <p className="note">The size limit must be between 0.5 and 1000 MB.</p>}
          <p className="note">Every image is redrawn as a JPEG, which also removes its location and camera details. The cover and captions use the PDF's built-in Latin font.</p>
        </div>
      </div>
    </div>
  );
}
