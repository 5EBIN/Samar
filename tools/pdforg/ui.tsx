'use client';
import { useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { takeHandFile } from '@/core/handoff';
import { latestOnly } from '@/core/latest';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { initPages, move, pdforg, reset, rotate, toggle, type OrgPage } from './tool';

const THUMBS = 80;
/** The tool's own limit (its options schema allows 5000 pages). */
const MAX_PAGES = 5000;

export default function OrganizePdf({ name }: { name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<OrgPage[]>([]);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [perSheet, setPerSheet] = useState<1 | 2 | 4>(1);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const urls = useRef<string[]>([]);
  // Only the newest file counts: a PDF dropped while the sample is still being made must not be replaced by it.
  const latest = useRef(latestOnly()).current;
  const clearUrls = () => { urls.current.forEach(u => URL.revokeObjectURL(u)); urls.current = []; };
  useEffect(() => clearUrls, []);

  const load = async (f: File, ticket = latest.next()) => {
    setBusy('Rendering pages…'); setMsg(null);
    try {
      const r = await runEngine('pdfjs', { op: 'render', pdf: await f.arrayBuffer(), scale: 0.3, type: 'image/jpeg', quality: 0.7, maxPages: THUMBS });
      if (!latest.isLatest(ticket)) return;
      clearUrls();
      const t: Record<number, string> = {};
      for (const p of r.pages!) { const u = URL.createObjectURL(new Blob([p.bytes as BlobPart], { type: 'image/jpeg' })); urls.current.push(u); t[p.n] = u; }
      // Every page is listed and saved; only the first THUMBS get pictures (Part 4: pages past 80 used to be dropped on save).
      if (r.numPages > MAX_PAGES) throw new Error(`This PDF has ${r.numPages} pages; this tool handles up to ${MAX_PAGES}.`);
      setFile(f); setThumbs(t); setPages(initPages(r.numPages));
      if (r.numPages > THUMBS) setMsg({ kind: 'warn', text: `Pictures for the first ${THUMBS} pages only. All ${r.numPages} pages are kept, and later ones can be moved, rotated or deleted too.` });
    } catch (e) { if (latest.isLatest(ticket)) setMsg({ kind: 'err', text: errorText(e) }); }
    if (latest.isLatest(ticket)) setBusy('');
  };
  const sample = async () => {
    const ticket = latest.next();
    setBusy('Making sample…');
    try {
      const r = await runEngine('pdf-lib', { op: 'sample', title: 'Handout', pages: 6, hue: [0.4, 0.2, 0.7] });
      if (!latest.isLatest(ticket)) return;
      await load(new File([r.bytes! as BlobPart], 'Handout.pdf', { type: 'application/pdf' }), ticket);
    } catch (e) { if (latest.isLatest(ticket)) { setMsg({ kind: 'err', text: errorText(e) }); setBusy(''); } }
  };
  useEffect(() => { const f = takeHandFile(pdforg.accepts); if (f) void load(f); else void sample(); }, []);

  const kept = pages.filter(p => !p.del).length;
  const save = async () => {
    if (!file) return;
    setBusy('Saving…'); setMsg(null);
    try {
      const r = await runTool(pdforg, [file], { pages, perSheet });
      setMsg({ kind: 'ok', text: r.message });
      for (const o of r.files) saveFile(o.name, o.bytes, o.type);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };

  return (
    <div className="page">
      <ToolHead name={name} hook="Pages in the wrong order and time running out? Reorder, rotate or delete them here, without uploading the file." sub="Delete, move and rotate pages, then save. Optional: several pages per sheet for printing handouts." />
      <div className="work">
        <div className="card">
          <div className="spread"><h2 className="h3 m0">{pages.length} pages</h2><span className="note m0">Use the buttons under each page.</span></div>
          <div className="oggrid mt12">
            {busy === 'Rendering pages…' && <p className="sub">Rendering pages…</p>}
            {pages.map((p, i) => (
              <div key={p.n} className={p.del ? 'ogp del' : 'ogp'}>
                <div className="ogt">{thumbs[p.n] ? <img src={thumbs[p.n]} alt={`Page ${p.n}`} className={p.rot ? 'r' + p.rot : undefined} /> : <span className="note">Page {p.n}{p.rot ? ` · ${p.rot}°` : ''}</span>}</div>
                <div className="spread tight">
                  <b className="og-n">{p.n}{p.del ? ' · deleted' : ''}</b>
                  <span className="row tight">
                    <button className="btn sm" aria-label={`Move page ${p.n} left`} disabled={!i} onClick={() => setPages(move(pages, i, -1))}>←</button>
                    <button className="btn sm" aria-label={`Move page ${p.n} right`} disabled={i === pages.length - 1} onClick={() => setPages(move(pages, i, 1))}>→</button>
                    <button className="btn sm" aria-label={`Rotate page ${p.n}`} onClick={() => setPages(rotate(pages, i))}>↻</button>
                    <button className="btn sm" aria-label={`${p.del ? 'Restore' : 'Delete'} page ${p.n}`} onClick={() => setPages(toggle(pages, i))}>{p.del ? '↩' : '✕'}</button>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="card stack">
          <Dropzone accept=".pdf,application/pdf" title={file ? file.name : 'Drop a PDF'} hint={file ? 'drop another to replace' : 'or tap to choose'} onFiles={fs => void load(fs[0]!)} />
          <div><label htmlFor="ogn">Pages per sheet</label>
            <select id="ogn" className="field" value={perSheet} onChange={e => setPerSheet(+e.target.value as 1 | 2 | 4)}>
              <option value={1}>1 (normal)</option><option value={2}>2 per A4 sheet</option><option value={4}>4 per A4 sheet</option>
            </select></div>
          <div className="stats"><div className="stat"><span>Kept</span><b>{kept}</b></div><div className="stat"><span>Deleted</span><b>{pages.length - kept}</b></div></div>
          <button className="btn p wide" disabled={!kept || !!busy} onClick={save}>{busy === 'Saving…' ? busy : 'Save PDF'}</button>
          <button className="btn wide" onClick={() => setPages(reset(pages))}>Reset</button>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'Making sample…' ? busy : 'Try a sample PDF'}</button>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
