'use client';
import { useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import FileList from '@/components/ui/FileList';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { kb } from '@/core/format';
import { takeHandAnyFile, takeHandFile } from '@/core/handoff';
import { latestOnly } from '@/core/latest';
import { browserCtx, errorText } from '@/core/run';
import { saveFile } from '@/core/save';
import { SAMPLE_CUST } from '@/lib/csv';
import { createZip, MAX_INPUT, openZip, zipFileName, type Entry } from './tool';

const ZIP = ['.zip', 'application/zip', 'application/x-zip-compressed'];
const enc = (s: string) => new TextEncoder().encode(s);

function Create({ first }: { first: File | null }) {
  const [files, setFiles] = useState<File[]>(first ? [first] : []);
  const [name, setName] = useState('files');
  const [size, setSize] = useState<number | null>(null);
  const [busy, setBusy] = useState<'' | 'zip' | 'sample'>('');
  const [msg, setMsg] = useState<MsgState>(null);
  const total = files.reduce((s, f) => s + f.size, 0);
  const change = (fs: File[]) => { setFiles(fs); setSize(null); setMsg(null); };

  const sample = async () => {
    setBusy('sample'); setMsg(null);
    try {
      const [img, pdf] = await Promise.all([runEngine('canvas', { op: 'sampleImage' }), runEngine('pdf-lib', { op: 'sample', title: 'Brief', pages: 1, hue: [0.15, 0.39, 0.92] })]);
      change([...files, new File([img.bytes! as BlobPart], 'sample.png', { type: 'image/png' }),
        new File(['Project notes\n\nThese files were zipped in the browser.'], 'notes.txt', { type: 'text/plain' }),
        new File([pdf.bytes! as BlobPart], 'Brief.pdf', { type: 'application/pdf' })]);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const make = async () => {
    setBusy('zip'); setMsg(null);
    try {
      if (total > MAX_INPUT) throw new Error('Files over 500 MB in total are too large for this tab.');
      const z = await createZip(browserCtx, await Promise.all(files.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), lastModified: f.lastModified }))));
      setSize(z.length);
      saveFile(zipFileName(name), new Blob([z as BlobPart], { type: 'application/zip' }));
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  return (
    <div className="work">
      <div className="card">
        <Dropzone accept="*" multiple title="Drop files" hint="any type, as many as you like" onFiles={fs => change([...files, ...fs])} />
        <FileList files={files} onChange={change} />
      </div>
      <div className="card stack">
        <div className="stats">
          <div className="stat"><span>Files</span><b>{files.length}</b></div>
          <div className="stat"><span>Total</span><b>{kb(total)}</b></div>
          <div className="stat"><span>ZIP size</span><b>{size == null ? '–' : kb(size)}</b></div>
        </div>
        <div><label htmlFor="zcn">ZIP name</label><input id="zcn" className="field" value={name} onChange={e => setName(e.target.value)} /></div>
        <button type="button" className="btn p wide" disabled={!files.length || !!busy} onClick={make}>{busy === 'zip' ? 'Zipping…' : 'Create and save ZIP'}</button>
        <button type="button" className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'sample' ? 'Making samples…' : 'Add sample files'}</button>
        <Msg m={msg} />
      </div>
    </div>
  );
}

function Open({ first }: { first: File | null }) {
  const [zipName, setZipName] = useState('');
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);
  // Only the newest file counts: a ZIP dropped while the sample is still being made must not be replaced by it.
  const latest = useRef(latestOnly()).current;

  const load = async (f: File, ticket = latest.next()) => {
    setBusy(true); setMsg(null);
    try {
      if (f.size > MAX_INPUT) throw new Error('Over 500 MB: too large for this tab.');
      const e = await openZip(browserCtx, await f.arrayBuffer());
      if (!latest.isLatest(ticket)) return;
      setEntries(e); setZipName(f.name);
    } catch (e) { if (latest.isLatest(ticket)) { setEntries(null); setZipName(''); setMsg({ kind: 'err', text: errorText(e) }); } }
    if (latest.isLatest(ticket)) setBusy(false);
  };
  const sample = async () => {
    const ticket = latest.next();
    try {
      const z = await runEngine('fflate', { op: 'zip', files: { 'project/notes.txt': enc('Hello from a sample archive.'), 'project/data/customers.csv': enc(SAMPLE_CUST), 'readme.md': enc('# Sample\nOpened in your browser.') } });
      if (!latest.isLatest(ticket)) return;
      await load(new File([z.bytes! as BlobPart], 'sample.zip', { type: 'application/zip' }), ticket);
    } catch (e) { if (latest.isLatest(ticket)) setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => { void (first ? load(first) : sample()); }, []);

  return (
    <div className="work">
      <div className="card">
        <div className="spread"><h3 className="m0">{zipName || 'Contents'}</h3>{entries && <span className="tag">{entries.length} {entries.length === 1 ? 'file' : 'files'}</span>}</div>
        <div className="files" role="list" aria-label="Files in the ZIP">
          {entries?.map((e, i) => (
            <div className="fl" role="listitem" key={i}>
              <span title={e.path}>{e.path}</span><em>{kb(e.size)}</em>
              <button type="button" className="btn sm" aria-label={`Save ${e.path}`} onClick={() => saveFile(e.name, new Blob([e.data as BlobPart]))}>Save</button>
            </div>
          ))}
          {entries && !entries.length && <p className="sub">Empty archive.</p>}
        </div>
      </div>
      <div className="card stack">
        <Dropzone accept=".zip,application/zip" title={zipName || 'Drop a .zip file'} hint={zipName ? 'drop another to replace' : 'or tap to choose'} onFiles={fs => void load(fs[0]!)} />
        <button type="button" className="btn wide" disabled={busy} onClick={() => void sample()}>Try a sample ZIP</button>
        <Msg m={msg} />
        <p className="note m0">Folder paths are shown but files are saved by name only. Archives that would expand past 500 MB, or that are password-protected, are refused.</p>
      </div>
    </div>
  );
}

export default function ZipTool({ name }: { name: string }) {
  const [mode, setMode] = useState<'c' | 'x'>('c');
  const [hand, setHand] = useState<{ file: File | null; n: number }>({ file: null, n: 0 });
  useEffect(() => {
    // A handed .zip opens it; any other handed file starts a new ZIP. Read after hydration, so the server page matches.
    const z = takeHandFile(ZIP);
    if (z) { setMode('x'); setHand({ file: z, n: 1 }); return; }
    const f = takeHandAnyFile();
    if (f) setHand({ file: f, n: 1 });
  }, []);
  return (
    <div className="page">
      <ToolHead name={name} sub="Bundle files to send as one attachment, or look inside a .zip and save what you need." />
      <div className="mb14"><Seg label="Mode" value={mode} onChange={v => { setMode(v); setHand({ file: null, n: 0 }); }} options={[['c', 'Create ZIP'], ['x', 'Open ZIP']] as const} /></div>
      {mode === 'c' ? <Create key={hand.n} first={hand.file} /> : <Open key={hand.n} first={hand.file} />}
    </div>
  );
}
