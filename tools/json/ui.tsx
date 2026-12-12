'use client';
import { useEffect, useRef, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { formatJson, json, keepsNumbers, SAMPLE, type Indent } from './tool';

export default function JsonFormatter({ name }: { name: string }) {
  const [text, setText] = useState(SAMPLE);
  const [indent, setIndent] = useState<Indent>('2');
  const [sort, setSort] = useState(false);
  const [st, setSt] = useState<{ keys: number; depth: number; size: number } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const cur = useRef(text); cur.current = text;

  const run = (minify: boolean, t = cur.current, o = { indent, sort }) => {
    try {
      const r = formatJson(t, { minify, ...o });
      setText(r.text);
      setSt({ keys: r.keys, depth: r.depth, size: new Blob([r.text]).size });
      setMsg({ kind: 'ok', text: keepsNumbers() ? 'Valid JSON' : 'Valid JSON. This browser rounds numbers longer than 15 digits when formatting.' });
    } catch (e) { setSt(null); setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => {
    const f = takeHandFile(['.json', 'application/json']);
    if (!f) { run(false); return; }
    if (f.size > json.limits.maxBytes) { setMsg({ kind: 'err', text: 'Over 50 MB: too large for this tab.' }); return; }
    void f.text().then(t => { setText(t); run(false, t); }, e => setMsg({ kind: 'err', text: errorText(e) }));
  }, []);

  return (
    <div className="page">
      <ToolHead name={name} sub="Validate, pretty-print or minify. Errors show the exact line and column." />
      <div className="work">
        <div className="card">
          <textarea className="mono ta300" aria-label="JSON" spellCheck={false} value={text} onChange={e => setText(e.target.value)} />
          <Msg m={msg} />
        </div>
        <div className="card stack">
          <div><span className="lbl">Indent</span><Seg label="Indent" value={indent} onChange={v => { setIndent(v); run(false, cur.current, { indent: v, sort }); }} options={[['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tab']] as const} /></div>
          <label className="ck"><input type="checkbox" checked={sort} onChange={e => { setSort(e.target.checked); run(false, cur.current, { indent, sort: e.target.checked }); }} /> Sort keys</label>
          <div className="row">
            <button type="button" className="btn p" onClick={() => run(false)}>Format</button>
            <button type="button" className="btn" onClick={() => run(true)}>Minify</button>
            <button type="button" className="btn" onClick={() => void copyText(text)}>Copy</button>
            <button type="button" className="btn" onClick={() => saveFile('data.json', new Blob([text], { type: 'application/json' }))}>Save .json</button>
          </div>
          <div className="stats">
            <div className="stat"><span>Keys</span><b>{st ? st.keys.toLocaleString('en') : '–'}</b></div>
            <div className="stat"><span>Depth</span><b>{st ? st.depth : '–'}</b></div>
            <div className="stat"><span>Size</span><b>{st ? kb(st.size) : '–'}</b></div>
          </div>
        </div>
      </div>
    </div>
  );
}
