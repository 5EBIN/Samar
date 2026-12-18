'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Bar from '@/components/ui/Bar';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { putHand, takeHandFile } from '@/core/handoff';
import { browserCtx, errorText, readFiles } from '@/core/run';
import { copyText } from '@/core/save';
import { tok } from '@/lib/tokens';
import routes from '@/manifest/routes.json';
import { checkInput } from '../types';
import { LANGS, type Lang } from '@/engines/tesseract';
import { LANG_NAMES } from '../ocr/tool';
import { buildIndex, buildPrompt, isLow, markParts, SAMPLE, SAMPLE_QUESTION, search, type Chunk, type Dense, type Hit, type Index } from './search';
import { chunkAll, embedChunks, find, rag, readSources } from './tool';
import type { Answer } from './answer';

const MODEL_MB = 31;
/** The answer box (flag `rag-answer`), fixed at build time so a build with the flag off carries none of it. */
const RAG_ANSWER = process.env.LK_BUILD_RAG_ANSWER === '1';

/** A PNG's size from its header (IHDR width and height). */
const pngSize = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return { w: v.getUint32(16), h: v.getUint32(20) }; };

/** The part of a scanned page a passage was read from, beside the passage, so digits can be checked against the
 *  page itself (group 10). The page image stays a blob URL in this tab; the crop is an SVG view box onto it. */
function PageCrop({ url, size, box }: { url: string; size: { w: number; h: number }; box: [number, number, number, number] }) {
  const pad = 12, x = Math.max(0, box[0] - pad), y = Math.max(0, box[1] - pad);
  const w = Math.min(size.w - x, box[2] + 2 * pad), h = Math.min(size.h - y, box[3] + 2 * pad);
  return (
    <svg className="ocrcrop mt8" role="img" aria-label="The part of the page this passage was read from" viewBox={`${x} ${y} ${w} ${h}`} width={Math.round(w / 2)} height={Math.round(h / 2)}>
      <image href={url} width={size.w} height={size.h} />
    </svg>
  );
}

/** The sample index and its first results, built while rendering, so the server sends the page as it looks once
 * started and nothing moves (vitals gate, 12-14). Keyword search only, as on a first visit. */
function sampleStart() {
  const chunks = chunkAll(SAMPLE), ix = buildIndex(chunks);
  return { ix, words: chunks.reduce((a, c) => a + c.text.split(/\s+/).length, 0), hits: search(ix, SAMPLE_QUESTION.trim(), 4) };
}

export default function SearchYourFiles({ name }: { name: string }) {
  const router = useRouter();
  const [q, setQ] = useState(SAMPLE_QUESTION);
  const [k, setK] = useState(4);
  const [start] = useState(sampleStart);
  const [ix, setIx] = useState<Index | null>(start.ix);
  const [dense, setDense] = useState<Dense | null>(null);
  const [semantic, setSemantic] = useState(false);
  const [ocrLang, setOcrLang] = useState<Lang>('eng');
  const [sources, setSources] = useState<{ name: string; size: number }[]>(() => SAMPLE.map(([n, t]) => ({ name: n, size: t.length })));
  const [stats, setStats] = useState({ words: start.words, ms: 0 });
  const [hits, setHits] = useState<Hit[] | null>(start.hits);
  const [took, setTook] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<MsgState>(null);
  const [ans, setAns] = useState<Answer | null>(null);
  const seq = useRef(0);
  const [pages, setPages] = useState<Map<string, { url: string; size: { w: number; h: number } }>>(new Map());
  useEffect(() => () => { for (const p of pages.values()) URL.revokeObjectURL(p.url); }, [pages]);

  const prompt = hits ? buildPrompt(q.trim(), hits) : '';

  const run = async (index = ix, d = dense, question = q, count = k) => {
    if (!index) return;
    const my = ++seq.current, t0 = performance.now();
    try {
      const h = await find(browserCtx, index, d, question.trim().slice(0, 2000), count);
      if (my !== seq.current) return;
      setHits(h); setTook((performance.now() - t0).toFixed(1));
      setAns(null);
      if (RAG_ANSWER && d) {
        // Loaded only when the flag is on and meaning search already loaded blink (same model, same worker).
        const { answer } = await import('./answer');
        const embed = async (texts: string[]) => (await browserCtx.run('static-embed', { op: 'embed', texts })).vectors as Float32Array[];
        const a = await answer(question.trim().slice(0, 2000), h, embed);
        if (my === seq.current) setAns(a);
      }
    } catch (e) { if (my === seq.current) setMsg({ kind: 'err', text: errorText(e) }); }
  };

  const embed = async (index: Index) => {
    setBusy(`Loading the meaning model (about ${MODEL_MB} MB, once) and reading ${index.N.toLocaleString()} passages…`); setProgress(0);
    try { return await embedChunks(browserCtx, index.chunks, setProgress); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); setSemantic(false); return null; }
    finally { setBusy(''); }
  };

  /** clear: false keeps the results on screen while they are found again (the sample on first load), so nothing jumps. */
  const build = async (texts: [string, string][], sizes: { name: string; size: number }[], clear = true, extra: Chunk[] = []) => {
    const t0 = performance.now();
    const chunks = [...chunkAll(texts), ...extra];
    const index = buildIndex(chunks);
    setIx(index); setSources(sizes); if (clear) setHits(null);
    setStats({ words: chunks.reduce((a, c) => a + c.text.split(/\s+/).length, 0), ms: Math.max(1, Math.round(performance.now() - t0)) });
    if (!index.N) { setMsg({ kind: 'warn', text: 'No text was found in these files.' }); setDense(null); return; }
    const d = semantic ? await embed(index) : null;
    setDense(d);
    await run(index, d);
  };

  const load = async (files: File[]) => {
    setMsg(null);
    try { checkInput(rag, files.map(f => ({ name: f.name, type: f.type, size: f.size, bytes: new ArrayBuffer(0) }))); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); return; }
    setBusy('Reading files…'); setProgress(0);
    const { texts, chunks, failed, notes, pages: imgs } = await readSources(browserCtx, await readFiles(files), [ocrLang], p => { setBusy('Reading scanned pages with OCR…'); setProgress(p); });
    setBusy(''); setProgress(0);
    setPages(new Map([...imgs].map(([key, png]) => [key, { url: URL.createObjectURL(new Blob([png as BlobPart], { type: 'image/png' })), size: pngSize(png) }])));
    const said = [...notes, ...(failed.length ? [`Could not read ${failed.join(', ')}.`] : [])];
    if (said.length) setMsg({ kind: failed.length ? 'warn' : 'ok', text: said.join(' ') });
    const names = [...new Set([...texts.map(([n]) => n), ...chunks.map(c => c.src)])];
    if (names.length) await build(texts, names.map(n => ({ name: n, size: files.find(f => f.name === n)?.size ?? 0 })), true, chunks);
  };

  const toggle = async (on: boolean) => {
    setSemantic(on); setMsg(null);
    if (!on) { setDense(null); await run(ix, null); return; }
    if (!ix?.N) return;
    const d = await embed(ix);
    setDense(d);
    await run(ix, d);
  };

  useEffect(() => {
    const f = takeHandFile(rag.accepts);
    if (f) void load([f]);
    else void build(SAMPLE, SAMPLE.map(([n, t]) => ({ name: n, size: t.length })), false);
  }, []);

  return (
    <div className="page">
      <ToolHead name={name} sub="Drop documents or spreadsheets. They are split into passages and indexed in this tab. Search them, and the prompt below fills with only the matching passages, numbered. Copy it into any AI chat so the answer cites your files instead of guessing." />
      <div className="work">
        <div className="card stack">
          <div className="row nowrap">
            <input className="field grow" value={q} aria-label="Question" maxLength={2000} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void run(); }} />
            <button className="btn p" disabled={!ix || !!busy} onClick={() => void run()}>Search</button>
          </div>
          {RAG_ANSWER && hits ? (ans ? (
            <div className="answer m0" aria-live="polite">
              <b>{ans.shown}</b>
              {ans.found ? <>
                {ans.quotes.map((s, i) => <p className="sub" key={i}>“{s.text}” <em>{s.src} · {s.loc}</em></p>)}
                <p className="note">Copied word for word from your files. For a written answer, use the prompt below.</p>
              </> : <p className="note">Nothing in the passages answers this directly. The passages and the prompt below may still help.</p>}
            </div>
          ) : !dense ? <p className="note m0">Turn on meaning-based search to get a short answer copied from your files.</p> : null) : null}
          {hits == null ? null : hits.length ? <>
            {/* A second Copy prompt beside the count (Sebin 12-18), so the prompt can be copied without scrolling to the box below. */}
            <div className="spread"><p className="note m0">{hits.length} passages · {took} ms</p>
              <button className="btn sm p" disabled={!prompt} onClick={() => void copyText(prompt)}>Copy prompt</button></div>
            {hits.map((h, i) => (
              <div className="fl hit" key={i}>
                <div className="spread"><b>[{i + 1}] {h.src} · {h.loc}</b><span className="row g6">{isLow(h) ? <span className="tag warn" title={`Read with OCR at ${h.conf}% confidence: check the words before you rely on them.`}>low confidence</span> : null}<span className="tag">{h.via === 'keywords' && !dense ? `score ${h.score.toFixed(2)}` : h.via === 'both' ? 'words + meaning' : h.via === 'meaning' ? 'meaning' : 'words'}</span></span></div>
                <p className="sub pre mt8">{markParts(h.text.length > 600 ? h.text.slice(0, 600) + '…' : h.text, h.terms).map((p, j) => p.hit ? <mark key={j}>{p.text}</mark> : p.text)}</p>
                {h.page && h.box && pages.get(h.page) ? <PageCrop {...pages.get(h.page)!} box={h.box} /> : null}
              </div>
            ))}
          </> : <Msg m={{ kind: 'warn', text: dense ? 'No passage matches that question. Try other words.' : 'No passage shares a word with that question. Try other words, or turn on meaning-based search to catch synonyms.' }} />}
        </div>
        <div className="card stack">
          <Dropzone accept=".pdf,.csv,.tsv,.txt,.md,.json,.html,.htm" multiple title="Drop files to search" hint="PDF, CSV, text, Markdown or JSON. Several at once is fine." onFiles={fs => void load(fs)} />
          <div className="files">{sources.map(s => <div className="fl" key={s.name}><span>{s.name}</span><em>{kb(s.size)}</em><em /></div>)}</div>
          <div className="stats">
            <div className="stat"><span>Passages</span><b>{(ix?.N ?? 0).toLocaleString()}</b></div>
            <div className="stat"><span>Words</span><b>{stats.words.toLocaleString()}</b></div>
            <div className="stat"><span>Indexed in</span><b>{ix && stats.ms ? `${stats.ms} ms` : '–'}</b></div>
          </div>
          <div><label htmlFor="rk">Passages to include</label>
            <input type="range" id="rk" min={1} max={10} value={k} onChange={e => { const n = +e.target.value; setK(n); void run(ix, dense, q, n); }} />
            <span className="note m0">{k}</span></div>
          <div><label htmlFor="rol">Language of scanned pages</label>
            <select id="rol" className="field" value={ocrLang} onChange={e => setOcrLang(e.target.value as Lang)}>
              {LANGS.map(l => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
            </select>
            <p className="note m0 mt6">PDF pages with no text layer (scans) are read with OCR in this language, and the results say which pages were.</p></div>
          <label className="ck"><input type="checkbox" checked={semantic} disabled={!!busy} onChange={e => void toggle(e.target.checked)} /> Meaning-based search (blink-8M, about {MODEL_MB} MB the first time)</label>
          <p className="note mt8">Keyword search (BM25) finds passages that share words with your question. Meaning-based search adds a small embedding model that runs in this tab and merges both rankings, so “send it back” also finds “returns”.</p>
          {busy ? <div><p className="note m0">{busy}</p>{progress ? <Bar percent={progress * 100} label="Reading passages" /> : null}</div> : null}
          <Msg m={msg} />
        </div>
      </div>
      <div className="card sec">
        <div className="spread"><h2 className="m0">Prompt with sources</h2>
          <div className="row"><span className="tag">≈{tok(prompt).toLocaleString()} tokens</span>
            <button className="btn sm" disabled={!prompt} onClick={() => { putHand({ text: prompt }); router.push(routes.tokens); }}>Count tokens</button>
            <button className="btn sm p" disabled={!prompt} onClick={() => void copyText(prompt)}>Copy prompt</button></div></div>
        <div className="out short mt12" tabIndex={0}>{prompt}</div>
      </div>
    </div>
  );
}
