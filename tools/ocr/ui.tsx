'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { baseName } from '@/core/format';
import { putHand, takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { closeTesseract, LANGS, type Lang } from '@/engines/tesseract';
import routes from '@/manifest/routes.json';
import { DEFAULTS, LANG_NAMES, ocr, type Options } from './tool';
import { warmPaddle } from './warm';
import { type WeakMark, weakPieces } from './weak';

type Out = { text: string; pages: number; words: number; confidence: number; marks: WeakMark[] };

export default function Ocr({ name }: { name: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [langs, setLangs] = useState<Lang[]>(DEFAULTS.langs);
  const [cleanup, setCleanup] = useState<Options['cleanup']>(DEFAULTS.cleanup);
  const [out, setOut] = useState<Out | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const run = useRef(0);

  const read = async (f: File, ls: Lang[], cl: Options['cleanup'] = cleanup) => {
    const id = ++run.current;
    setFile(f); setOut(null); setMsg(null); setBusy('Reading…');
    warmPaddle(ls);
    try {
      const r = await runTool(ocr, [f], { ...DEFAULTS, langs: ls, cleanup: cl }, p => { if (id === run.current) setBusy(`Reading… ${Math.round(p * 100)}%`); });
      if (id !== run.current) return;
      const s = r.stats!;
      setOut({ text: r.files[0] ? new TextDecoder().decode(r.files[0].bytes).trimEnd() : '', pages: s.pages!, words: s.words!, confidence: s.confidence!, marks: r.marks ?? [] });
      setMsg(r.kind === 'warn' ? { kind: 'warn', text: r.message } : { kind: 'ok', text: r.message });
    } catch (e) { if (id === run.current) setMsg({ kind: 'err', text: errorText(e) }); }
    if (id === run.current) setBusy('');
  };
  useEffect(() => { const f = takeHandFile(ocr.accepts); if (f) void read(f, DEFAULTS.langs); }, []);
  // Leaving the tool ends the OCR workers and drops the language data they hold (Sebin 12-16).
  useEffect(() => () => { void closeTesseract(); }, []);
  const toggle = (l: Lang) => {
    const next = langs.includes(l) ? langs.filter(x => x !== l) : LANGS.filter(x => x === l || langs.includes(x));
    if (!next.length) return;
    setLangs(next);
  };
  const sample = async () => {
    setBusy('Making sample…'); setMsg(null);
    try {
      const r = await runEngine('canvas', { op: 'sampleShot' });
      setBusy('');
      await read(new File([r.bytes! as BlobPart], 'screenshot-sample.png', { type: 'image/png' }), langs);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); setBusy(''); }
  };
  const text = out?.text ?? '';
  const changed = !!file && !!out && !busy;

  return (
    <div className="page">
      <ToolHead name={name} hook="Need the text from a scan before time runs out? Read it here, with no upload and no queue." sub="Photos of pages, screenshots and scanned PDFs become text you can copy. Columns are read in order and tables keep their rows. The reading happens in this tab, and nothing is uploaded." />
      <div className="work">
        <div className="card">
          <div className="spread">
            <h3 className="m0">Text</h3>
            <div className="row">
              <button className="btn sm" disabled={!text} onClick={() => void copyText(text)}>Copy</button>
              <button className="btn sm" disabled={!text} onClick={() => { putHand({ text }); router.push(routes.tokens); }}>Count tokens</button>
              <button className="btn sm" disabled={!text || !file} onClick={() => file && saveFile(`${baseName(file.name)}-text.txt`, new Blob([text + '\n'], { type: 'text/plain' }))}>Save .txt</button>
            </div>
          </div>
          <div className="out tall mt10" dir="auto" aria-live="polite" tabIndex={0}>{busy.startsWith('Reading') ? busy : out ? (text ? weakPieces(text, out.marks).map((p, i) => p.conf === undefined ? p.text : <span key={i} className="weak" title={`low confidence (${p.conf}%)`}>{p.text}</span>) : 'No text found.') : 'Drop an image or a scanned PDF to see its text here.'}</div>
        </div>
        <div className="card stack">
          <Dropzone accept="image/*,.pdf,application/pdf" title={file ? file.name : 'Drop an image or scanned PDF'} hint={file ? 'drop another to replace' : 'or tap to choose'} onFiles={fs => void read(fs[0]!, langs)} />
          <div>
            <div className="lbl">Languages in the image</div>
            <div className="chips mt8">
              {LANGS.map(l => <button key={l} type="button" className={langs.includes(l) ? 'chip on' : 'chip'} aria-pressed={langs.includes(l)} onClick={() => toggle(l)}>{LANG_NAMES[l]}</button>)}
            </div>
          </div>
          <div><label htmlFor="ocl">Clean up before reading</label>
            <select id="ocl" className="field" value={cleanup} onChange={e => setCleanup(e.target.value as Options['cleanup'])}>
              <option value="auto">Photos and images (not PDF pages)</option>
              <option value="on">Always</option>
              <option value="off">Never</option>
            </select>
          </div>
          {changed && <button className="btn wide" onClick={() => file && void read(file, langs)}>Read again</button>}
          <div className="stats">
            <div className="stat"><span>Pages</span><b>{out ? out.pages : '–'}</b></div>
            <div className="stat"><span>Words</span><b>{out ? out.words.toLocaleString() : '–'}</b></div>
            <div className="stat"><span>Confidence</span><b>{out && out.words ? `${out.confidence}%` : '–'}</b></div>
          </div>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'Making sample…' ? busy : 'Try a sample screenshot'}</button>
          <Msg m={msg} />
          <div className="note mt8">
            <p className="m0">Works best on clear printed text. Columns are found and read one after the other. Photos are straightened, enlarged and evenly lit before reading. Tables come out one row per line, cells split by tabs, and a page with a table is flagged, because rows can still be lost.</p>
            <ul className="ocrtips">
              <li>Crop to the text.</li>
              <li>Photograph the page flat, in good light.</li>
              <li>Pick the right language.</li>
            </ul>
          </div>
          <p className="note mt8">The first read downloads the reading engine (about 4 MB) and each language you pick (English 5 MB, Arabic 2.5 MB, Hindi 1.7 MB). Your browser keeps them for next time. A PDF is read up to {DEFAULTS.maxPages} pages.</p>
        </div>
      </div>
    </div>
  );
}
