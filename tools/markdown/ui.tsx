'use client';
import { useEffect, useRef, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import SafeHtml from '@/components/SafeHtml';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { browserCtx, errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { htmlDocument, MAX_BYTES, SAMPLE, toHtml } from './tool';

export default function MarkdownToHtml({ name }: { name: string }) {
  const [md, setMd] = useState(SAMPLE);
  const [view, setView] = useState<'p' | 'h'>('p');
  const [html, setHtml] = useState('');
  const [removed, setRemoved] = useState(0);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  const run = async (text: string) => {
    const n = ++seq.current;
    try {
      const r = await toHtml(browserCtx, text);
      if (n !== seq.current) return;
      setHtml(r.html); setRemoved(r.removed); setMsg(null);
    } catch (e) { if (n === seq.current) { setHtml(''); setMsg({ kind: 'err', text: errorText(e) }); } }
  };
  useEffect(() => { const t = setTimeout(() => void run(md), 150); return () => clearTimeout(t); }, [md]);
  useEffect(() => {
    const f = takeHandFile(['.md', '.markdown', 'text/markdown']);
    if (!f) return;
    if (f.size > MAX_BYTES) { setMsg({ kind: 'err', text: 'Over 10 MB: too large for this tab.' }); return; }
    void f.text().then(setMd, e => setMsg({ kind: 'err', text: errorText(e) }));
  }, []);

  return (
    <div className="page">
      <ToolHead name={name} sub="Paste AI output or notes; get clean HTML with a sanitised preview." />
      <div className="two">
        <div className="card">
          <label htmlFor="mi">Markdown</label>
          <textarea id="mi" className="mono ta360" spellCheck={false} value={md} onChange={e => setMd(e.target.value)} />
        </div>
        <div className="card">
          <div className="spread">
            <Seg label="View" value={view} onChange={setView} options={[['p', 'Preview'], ['h', 'HTML']] as const} />
            <div className="row">
              <button type="button" className="btn sm" disabled={!html} onClick={() => void copyText(html)}>Copy HTML</button>
              <button type="button" className="btn sm" disabled={!html} onClick={() => saveFile('document.html', new Blob([htmlDocument(html)], { type: 'text/html' }))}>Save .html</button>
            </div>
          </div>
          <div className="mt10 wrapany" role="region" aria-label={view === 'p' ? 'Preview' : 'HTML source'}>
            {/* Cleaned by the dompurify engine, then written as TrustedHTML (core/trusted-html.ts). */}
            {view === 'p' ? <SafeHtml className="mdp" html={html} profile="markdown" /> : <div className="out" tabIndex={0}>{html}</div>}
          </div>
          {removed > 0 && <Msg m={{ kind: 'warn', text: `The cleaner removed ${removed} unsafe ${removed === 1 ? 'item' : 'items'} (scripts, event handlers, unsafe links or forms).` }} />}
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
