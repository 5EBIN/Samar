'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Bar from '@/components/ui/Bar';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import StackBar from '@/components/ui/StackBar';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandFile } from '@/core/handoff';
import { browserCtx, errorText, readFiles } from '@/core/run';
import { saveFile } from '@/core/save';
import { findCol, fromLines, guessCol, loadTable, parseTable, SURVEY_SAMPLE, type Table } from '@/lib/table';
import routes from '@/manifest/routes.json';
import { checkInput } from '../types';
import { analyse, applyFixes, counts, forRag, LABELS, MEANING_MAX, notLatin, notLatinNote, survtext, themeTable, toCsv, type Analysis, type Label } from './tool';

const MODEL_MB = 31;
const SHOWN = 200;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (x: number) => (x > 0 ? '+' : '') + x.toFixed(2);
const tone = (l: Label) => (l === 'Positive' ? 'ok' : l === 'Negative' ? 'bad' : 'warn');

export default function FeedbackAnalyser({ name }: { name: string }) {
  const router = useRouter();
  const [table, setTable] = useState<Table | null>(null);
  const [file, setFile] = useState('');
  const [col, setCol] = useState(0);
  const [seg, setSeg] = useState(-1);
  const [meaning, setMeaning] = useState(false);
  const [a, setA] = useState<Analysis | null>(null);
  const [fixes, setFixes] = useState<Record<string, Label>>({});
  const [fS, setFS] = useState<'all' | Label>('all');
  const [fT, setFT] = useState('all');
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  const run = async (t: Table, c: number, s: number, m: boolean) => {
    const my = ++seq.current;
    setBusy(m ? `Loading the meaning model (about ${MODEL_MB} MB, once) and reading the comments…` : 'Reading the comments…'); setProgress(0);
    try {
      const r = await analyse(browserCtx, t, { col: c, seg: s, meaning: m }, setProgress);
      if (my !== seq.current) return;
      setA(r); setMsg(r.tooMany ? { kind: 'warn', text: `The meaning check reads up to ${MEANING_MAX.toLocaleString('en')} comments, so these labels use VADER alone.` } : null);
    } catch (e) {
      if (my !== seq.current) return;
      setA(null); setMsg({ kind: 'err', text: errorText(e) });
      if (m) setMeaning(false);
    } finally { if (my === seq.current) setBusy(''); }
  };
  const use = (t: Table, label: string) => {
    const c = guessCol(t.h, /comment|feedback|text|answer|why|review|open/i), s = findCol(t.h, /region|segment|group|plan|country|city/i);
    setTable(t); setFile(label); setCol(c); setSeg(s); setFixes({}); setFT('all'); setFS('all');
    void run(t, c, s, meaning);
  };
  const load = async (f: File) => {
    try { const [inf] = await readFiles([f]); checkInput(survtext, [inf!]); use(await loadTable(browserCtx, inf!), f.name); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => {
    const f = takeHandFile(survtext.accepts);
    if (f) void load(f); else use(parseTable(SURVEY_SAMPLE), 'Sample: 25 grocery-delivery comments (invented)');
  }, []);

  const cs = useMemo(() => (a ? applyFixes(a.comments, fixes) : []), [a, fixes]);
  const themes = useMemo(() => themeTable(cs), [cs]);
  const k = counts(cs);
  const foreign = notLatin(cs);
  const shown = cs.filter(x => (fT === 'all' || x.theme === fT) && (fS === 'all' || x.label === fS));
  const change = (c: number, s: number, m: boolean) => { setCol(c); setSeg(s); setMeaning(m); setFixes({}); setFT('all'); if (table) void run(table, c, s, m); };
  const fix = (i: number, l: Label) => setFixes(f => ({ ...f, [String(i)]: l }));
  const ask = () => {
    if (!shown.length) return;
    putHand({ file: new File([forRag(shown)], 'survey-comments.csv', { type: 'text/csv' }) });
    router.push(routes.rag);
  };

  return (
    <div className="page">
      <ToolHead name={name} badge="Nothing is uploaded" sub="Drop survey comments or a reviews export. See what people praise and complain about, with the words behind each score, grouped into themes. No sign-up, no data analyst, and the file never leaves this computer." />
      <div className="work">
        <div className="card stack">
          <div className="stats">{([['Comments', k.n], ['Positive', k.p], ['Negative', k.ng], ['Unsure', k.u]] as const).map(([l, v]) => <div className="stat" key={l}><span>{l}</span><b>{v}</b></div>)}</div>
          {foreign > 0 && <Msg m={{ kind: 'warn', text: notLatinNote(foreign, cs.length) }} />}
          {busy ? <div><p className="note m0">{busy}</p>{progress ? <Bar percent={progress * 100} label="Reading comments" /> : null}</div> : null}
          <div className="scroll">
            <table>
              <thead><tr><th>Theme</th><th>Comments</th><th>Sentiment</th><th>Net</th></tr></thead>
              <tbody>{themes.map(x => (
                <tr key={x.t}>
                  <td><button className={fT === x.t ? 'chip on' : 'chip'} aria-pressed={fT === x.t} onClick={() => setFT(fT === x.t ? 'all' : x.t)}>{cap(x.t)}</button></td>
                  <td>{x.n}</td>
                  <td className="minw120"><StackBar label={cap(x.t)} parts={[{ percent: x.p / x.n * 100, tone: 'ok', label: 'Positive' }, { percent: x.u / x.n * 100, tone: 'mid', label: 'Unsure' }, { percent: x.ng / x.n * 100, tone: 'bad', label: 'Negative' }]} /></td>
                  <td>{x.p - x.ng > 0 ? '+' : ''}{x.p - x.ng}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="spread">
            <div className="chips">
              {(['all', ...LABELS] as const).map(l => <button key={l} className={fS === l ? 'chip on' : 'chip'} aria-pressed={fS === l} onClick={() => setFS(l)}>{l === 'all' ? 'All' : l}</button>)}
              {fT !== 'all' && <button className="chip on" onClick={() => setFT('all')}>Theme: {fT} ×</button>}
            </div>
            <div className="row">
              <button className="btn sm" disabled={!cs.length} onClick={() => saveFile('comments-analysed.csv', new Blob([toCsv(cs)], { type: 'text/csv' }))}>Export CSV</button>
              <button className="btn sm p" disabled={!shown.length} onClick={ask}>Ask with sources</button>
            </div>
          </div>
          <div className="files">
            {shown.length ? shown.slice(0, SHOWN).map(x => (
              <div className="fl cmt" key={x.i}>
                <div className="spread">
                  <span className={`pill ${tone(x.label)}`}>{x.label}{x.fixed ? ' (yours)' : ` ${signed(x.c)}`}</span>
                  <span className="tag">{x.theme}{x.seg ? ` · ${x.seg}` : ''}</span>
                </div>
                <p className="sub mt4 mb0">{x.t}</p>
                <div className="spread mt4">
                  <p className="note m0">{x.cue ? <>Complaint phrase: “{x.cue}”</> : x.why.length ? <>Because: {x.why.map(([w, v]) => `${w} ${v > 0 ? '+' : ''}${v}`).join(', ')}</> : 'No sentiment words found.'}{x.h != null && <> · Meaning check: {x.h}</>}</p>
                  <select className="field lsel" aria-label={`Label for row ${x.i + 2}`} value={x.label} onChange={e => fix(x.i, e.target.value as Label)}>{LABELS.map(l => <option key={l}>{l}</option>)}</select>
                </div>
              </div>
            )) : <p className="sub">{a ? 'No comments match these filters.' : ''}</p>}
            {shown.length > SHOWN && <p className="note">Showing the first {SHOWN} of {shown.length}. Export the CSV to see them all.</p>}
          </div>
        </div>
        <div className="card stack">
          <Dropzone accept={survtext.accepts.join(',')} title={file && !file.startsWith('Sample') ? file : 'Drop comments or reviews'} hint="CSV, Excel, TSV, JSON, or a text file with one comment per line." onFiles={fs => void load(fs[0]!)} />
          <details className="more mt0">
            <summary>Or paste comments</summary>
            <label htmlFor="tp" className="vh">Comments, one per line</label>
            <textarea id="tp" className="ugta mt8" maxLength={2_000_000} placeholder="One comment per line" value={paste} onChange={e => setPaste(e.target.value)} />
            <button className="btn sm mt4" disabled={!paste.trim()} onClick={() => { try { use(fromLines(paste), 'Pasted comments'); } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); } }}>Analyse pasted text</button>
          </details>
          <div className="row">
            <div className="f1"><label htmlFor="tc">Comment column</label>
              <select id="tc" className="field" value={col} onChange={e => change(+e.target.value, seg, meaning)}>{table?.h.map((h, i) => <option key={i} value={i}>{h}</option>)}</select></div>
            <div className="f1"><label htmlFor="tg">Segment</label>
              <select id="tg" className="field" value={seg} onChange={e => change(col, +e.target.value, meaning)}><option value={-1}>Nothing</option>{table?.h.map((h, i) => <option key={i} value={i}>{h}</option>)}</select></div>
          </div>
          <label className="ck"><input type="checkbox" checked={meaning} disabled={!!busy} onChange={e => change(col, seg, e.target.checked)} /> Meaning check (blink-8M, about {MODEL_MB} MB the first time)</label>
          <p className="note mt0"><b>Sentiment:</b> VADER, a published rule-based method (negation, “very”, “but”, “!!”). Weak scores are marked Unsure instead of guessed. Common complaint phrases (“never replied”, “did not fix”, “still waiting”, “overcharged”) count as negative even when the words sound friendly. The meaning check adds a small model that runs in this tab, trained on 100 hand-labelled reviews, and labels a comment only when it and VADER agree. Sarcasm fools both, so check the Unsure and surprising ones, and change any label before you export.</p>
          <p className="note mt0"><b>Themes:</b> words that several comments share. With the meaning check on, each comment joins the theme closest in meaning.{file.startsWith('Sample') ? ` ${file}.` : ''}</p>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
