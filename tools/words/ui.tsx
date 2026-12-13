'use client';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandFile, takeHandText } from '@/core/handoff';
import { browserCtx, errorText } from '@/core/run';
import routes from '@/manifest/routes.json';
import { countText, duration, MAX_BYTES, SAMPLE, SYNC_CHARS, type Counts } from './tool';

export default function WordCounter({ name }: { name: string }) {
  const router = useRouter();
  const [text, setText] = useState(SAMPLE);
  const [msg, setMsg] = useState<MsgState>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const deferred = useDeferredValue(text);
  // Short text is counted at once; long text in the worker, so a big paste never freezes the page. Only the newest count shows.
  const [c, setC] = useState<Counts>(() => countText(SAMPLE));
  const [counting, setCounting] = useState(false);
  const run = useRef(0);
  useEffect(() => {
    const id = ++run.current;
    if (deferred.length <= SYNC_CHARS) { setC(countText(deferred)); setCounting(false); return; }
    setCounting(true);
    browserCtx.run('textcount', { op: 'count', text: deferred }).then(
      r => { if (id === run.current) { setC(r); setCounting(false); } },
      e => { if (id === run.current) { setCounting(false); setMsg({ kind: 'err', text: errorText(e) }); } });
  }, [deferred]);

  useEffect(() => {
    const t = takeHandText();
    if (t != null) { setText(t); return; }
    const f = takeHandFile(['text/', '.txt', '.md']);
    if (!f) return;
    if (f.size > MAX_BYTES) { setMsg({ kind: 'err', text: 'Over 20 MB: too large for this tab.' }); return; }
    void f.text().then(setText, e => setMsg({ kind: 'err', text: errorText(e) }));
  }, []);

  const n = (v: number) => v.toLocaleString('en');
  const stats: [string, string][] = [['Words', n(c.words)], ['Characters', n(c.chars)], ['No spaces', n(c.noSpaces)], ['Sentences', n(c.sentences)],
    ['Paragraphs', n(c.paragraphs)], ['Reading', duration(c.readingSec)], ['Speaking', duration(c.speakingSec)]];
  return (
    <div className="page">
      <ToolHead name={name} sub="Words, characters, sentences and paragraphs, with reading and speaking time. Works for Arabic and Hindi too." />
      <div className="work">
        <div className="card">
          <textarea ref={ta} className="ta320" aria-label="Text" value={text} onChange={e => setText(e.target.value)} />
          <Msg m={msg} />
        </div>
        <div className="card stack">
          {counting ? <p className="note m0" role="status">Counting…</p> : null}
          <div className="stats" role="group" aria-label="Counts" aria-busy={counting}>
            {stats.map(([k, v]) => <div key={k} className="stat"><span>{k}</span><b>{v}</b></div>)}
          </div>
          <div>
            <h3>Most used words</h3>
            <div>{c.top.length ? c.top.map(([w, k]) => <span key={w} className="tag">{w} · {k}</span>) : <span className="sub">Type to see repeated words.</span>}</div>
          </div>
          <div className="row">
            <button type="button" className="btn sm" disabled={!text.trim()} onClick={() => { putHand({ text }); router.push(routes.tokens); }}>Count tokens</button>
            <button type="button" className="btn sm" onClick={() => { setText(''); ta.current?.focus(); }}>Clear</button>
          </div>
        </div>
      </div>
    </div>
  );
}
