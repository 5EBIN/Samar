'use client';
import { useRef, useState } from 'react';
import Msg, { type MsgState } from './Msg';

export const CSV_MAX_BYTES = 50e6;
/** The demo's csvBox and wireLoad: a labelled CSV text area with a Load file button. Files over 50 MB are refused. */
export default function CsvBox({ id, label, value, onChange, tall = 170 }: { id: string; label: string; value: string; onChange(v: string): void; tall?: 170 | 260 | 300 }) {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  return (
    <div>
      <div className="spread">
        <label htmlFor={id} className="m0">{label}</label>
        <button type="button" className="btn sm" onClick={() => input.current?.click()}>Load file</button>
        <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" hidden aria-label={`${label}: file`} onChange={async e => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          if (f.size > CSV_MAX_BYTES) { setMsg({ kind: 'err', text: 'Over 50 MB: use Split a large CSV.' }); return; }
          try {
            const t = await f.text();
            onChange(t);
            // An empty file clears the box and says so, rather than looking as if nothing was loaded.
            setMsg(t.trim() ? null : { kind: 'warn', text: `${f.name} is empty.` });
          } catch { setMsg({ kind: 'err', text: `${f.name} could not be read.` }); }
        }} />
      </div>
      <textarea id={id} className={`mono mt8 ta${tall}`} spellCheck={false} value={value} onChange={e => onChange(e.target.value)} />
      <Msg m={msg} />
    </div>
  );
}
