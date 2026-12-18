'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import type { Rect } from '@/engines/pdfjs';
import { boxAt, markedPages, pdfredact, type Options } from './tool';

type Boxes = Options['boxes'];
type Shown = { img: ImageBitmap; ptW: number; ptH: number };
const VIEW_SCALE = 1.5;

export default function RedactPdf({ name }: { name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(0);
  const [pg, setPg] = useState(1);
  const [boxes, setBoxes] = useState<Boxes>({});
  const [query, setQuery] = useState('');
  const [strip, setStrip] = useState(true);
  const [busy, setBusy] = useState<'' | 'load' | 'find' | 'go' | 'sample'>('');
  const [progress, setProgress] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [ver, setVer] = useState(0);
  const cv = useRef<HTMLCanvasElement>(null), shown = useRef<Shown | null>(null), drag = useRef<[number, number] | null>(null), seq = useRef(0);

  const marked = markedPages(boxes), total = marked.reduce((s, n) => s + boxes[String(n)]!.length, 0);

  /** Draws the page picture and this page's boxes; while dragging, the box being drawn as an outline. */
  const paint = useCallback((draft?: Rect) => {
    const c = cv.current, s = shown.current;
    if (!c || !s) return;
    const x = c.getContext('2d')!, k = c.width / s.ptW;
    x.drawImage(s.img, 0, 0);
    x.fillStyle = 'rgba(0,0,0,.85)';
    for (const b of boxes[String(pg)] ?? []) x.fillRect(b[0] * k, b[1] * k, b[2] * k, b[3] * k);
    if (draft) { x.strokeStyle = '#2563EB'; x.lineWidth = 2; x.strokeRect(draft[0] * k, draft[1] * k, draft[2] * k, draft[3] * k); }
  }, [boxes, pg]);

  const show = useCallback(async (f: File, n: number) => {
    const my = ++seq.current;
    const r = await runEngine('pdfjs', { op: 'render', pdf: await f.arrayBuffer(), scale: VIEW_SCALE, type: 'image/png', pages: [n] });
    const p = r.pages![0]!;
    const img = await createImageBitmap(new Blob([p.bytes as BlobPart], { type: 'image/png' }));
    if (my !== seq.current) { img.close(); return; }
    shown.current?.img.close();
    shown.current = { img, ptW: p.ptWidth, ptH: p.ptHeight };
    if (cv.current) { cv.current.width = p.width; cv.current.height = p.height; }
    setPages(r.numPages); setVer(v => v + 1);
  }, []);
  useEffect(() => { paint(); }, [paint, ver]);
  useEffect(() => () => shown.current?.img.close(), []);

  const load = async (f: File) => {
    setBusy('load'); setMsg(null);
    try { setFile(f); setBoxes({}); setPg(1); await show(f, 1); }
    catch (e) { setFile(null); setPages(0); setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  useEffect(() => { const f = takeHandFile(pdfredact.accepts); if (f) void load(f); }, []);

  const turn = async (n: number) => {
    if (!file || n < 1 || n > pages) return;
    setPg(n);
    try { await show(file, n); } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect(), s = shown.current!;
    return [(e.clientX - r.left) * s.ptW / r.width, (e.clientY - r.top) * s.ptH / r.height];
  };
  const rect = (a: [number, number], b: [number, number]): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!shown.current || busy) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = at(e); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { if (drag.current) paint(rect(drag.current, at(e))); };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = drag.current;
    if (!st) return;
    drag.current = null;
    const p = at(e), r = rect(st, p), key = String(pg), list = [...(boxes[key] ?? [])];
    if (r[2] < 4 && r[3] < 4) { const i = boxAt(list, p[0], p[1]); if (i >= 0) list.splice(i, 1); else { paint(); return; } }
    else list.push(r);
    setBoxes({ ...boxes, [key]: list });
  };

  const find = async () => {
    if (!file || !query.trim()) return;
    setBusy('find'); setMsg(null);
    try {
      const r = await runEngine('pdfjs', { op: 'find', pdf: await file.arrayBuffer(), query });
      const next: Boxes = { ...boxes };
      for (const [k, list] of Object.entries(r.boxes ?? {})) next[k] = [...(next[k] ?? []), ...list];
      setBoxes(next);
      const n = r.count ?? 0;
      setMsg(n ? { kind: 'ok', text: `Marked ${n} match${n > 1 ? 'es' : ''}. Check each page.` } : { kind: 'warn', text: 'No text matches. Scanned pages have no text layer: draw boxes by hand.' });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  const go = async () => {
    if (!file || !total) return;
    setBusy('go'); setMsg(null);
    try {
      const r = await runTool(pdfredact, [file], { boxes, stripMeta: strip }, p => setProgress(`Redacting… ${Math.round(p * 100)}%`));
      saveFile(r.files[0]!.name, r.files[0]!.bytes, 'application/pdf');
      setMsg({ kind: 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy(''); setProgress('');
  };

  const sample = async () => {
    setBusy('sample'); setMsg(null);
    try {
      const r = await runEngine('pdf-lib', { op: 'letter' });
      const f = new File([r.bytes! as BlobPart], 'offer-letter-sample.pdf', { type: 'application/pdf' });
      setFile(f); setBoxes({}); setPg(1); await show(f, 1);
      setQuery('salary');
      const m = await runEngine('pdfjs', { op: 'find', pdf: await f.arrayBuffer(), query: 'salary' });
      setBoxes(m.boxes ?? {});
      setMsg({ kind: 'ok', text: `Marked ${m.count ?? 0} match${m.count === 1 ? '' : 'es'}. Check each page.` });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="Private details in a PDF you need to share?" sub="Many editors only draw a black box over text that can still be copied. Here, marked pages become pictures, so the text underneath is gone and those pages have no selectable text. Other pages stay unchanged. Automated detection can miss items. Review the output before sharing." />
      <div className="work">
        <div className="card">
          <div className="spread mb10">
            <div className="row">
              <button className="btn sm" aria-label="Previous page" disabled={!file || pg <= 1} onClick={() => void turn(pg - 1)}>←</button>
              <span className="tag">{file && pages ? `Page ${pg} of ${pages}` : '–'}</span>
              <button className="btn sm" aria-label="Next page" disabled={!file || pg >= pages} onClick={() => void turn(pg + 1)}>→</button>
            </div>
            <span className="note m0">Drag on the page to add a box. Tap a box to remove it.</span>
          </div>
          <div className="rdw">
            <canvas ref={cv} className="rdc" width={595} height={842} aria-label="Page preview: drag to add a redaction box"
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; paint(); }} hidden={!file} />
            {!file && <p className="note">Drop a PDF, or try the sample letter.</p>}
          </div>
        </div>
        <div className="card stack">
          <Dropzone accept=".pdf,application/pdf" title={file ? file.name : 'Drop a PDF'} hint={file ? `${pages} pages · drop another to replace` : 'or tap to choose'} onFiles={fs => void load(fs[0]!)} />
          <div>
            <label htmlFor="rds">Find and mark text</label>
            <div className="row nowrap">
              <input id="rds" className="field" placeholder="e.g. salary, @example.com" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void find(); }} />
              <button className="btn" disabled={!file || !!busy} onClick={find}>{busy === 'find' ? 'Finding…' : 'Mark all'}</button>
            </div>
          </div>
          <div className="stats">
            <div className="stat"><span>Boxes</span><b>{total}</b></div>
            <div className="stat"><span>Pages affected</span><b>{marked.length}</b></div>
          </div>
          <label className="ck"><input type="checkbox" checked={strip} onChange={e => setStrip(e.target.checked)} /> Remove document metadata (author, title)</label>
          <button className="btn p wide" disabled={!total || !!busy} onClick={go}>{busy === 'go' ? progress || 'Redacting…' : 'Apply redactions and save'}</button>
          <button className="btn wide" disabled={!total || !!busy} onClick={() => setBoxes({})}>Clear all boxes</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making sample…' : 'Try a sample letter'}</button>
          <Msg m={msg} />
        </div>
      </div>
      <p className="note">Pages you redact become images, so their remaining text is no longer selectable or searchable. Pages without boxes are copied unchanged.</p>
    </div>
  );
}
