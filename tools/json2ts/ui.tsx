'use client';
import { useEffect, useMemo, useState } from 'react';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { generate, json2ts, SAMPLE, type View } from './tool';

export default function JsonToTs({ name }: { name: string }) {
  const [text, setText] = useState(SAMPLE);
  const [root, setRoot] = useState('User');
  const [view, setView] = useState<View>('ts');
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    const f = takeHandFile(['.json', 'application/json']);
    if (!f) return;
    if (f.size > json2ts.limits.maxBytes) { setLoadErr('Over 50 MB: too large for this tab.'); return; }
    void f.text().then(setText, e => setLoadErr(errorText(e)));
  }, []);
  const r = useMemo(() => { try { return generate(text, view, root); } catch (e) { return { err: errorText(e) }; } }, [text, view, root]);
  const out = 'out' in r ? r.out : '';

  return (
    <div className="page">
      <ToolHead name={name} sub="Paste a sample API response. Fields missing from some items become optional, mixed values become unions, and nested objects get their own interfaces." />
      <div className="two">
        <div className="card">
          <div className="spread">
            <label htmlFor="tj" className="m0">JSON</label>
            <span className="row g6"><label htmlFor="tn" className="m0 fw5">Root name</label><input id="tn" className="field slim" value={root} onChange={e => setRoot(e.target.value)} /></span>
          </div>
          <textarea id="tj" className="mono ta360 mt8" spellCheck={false} value={text} onChange={e => { setText(e.target.value); setLoadErr(''); }} />
          {(loadErr || 'err' in r) ? <div className="msg err" role="alert">{loadErr || ('err' in r ? r.err : '')}</div> : 'items' in r && r.items !== undefined ? <div className="msg ok" role="status">Merged {r.items} items into one type.</div> : null}
        </div>
        <div className="card">
          <div className="spread">
            <Seg label="Output" value={view} onChange={setView} options={[['ts', 'TypeScript'], ['zod', 'zod'], ['schema', 'JSON Schema']] as const} />
            <div className="row">
              <button type="button" className="btn sm" disabled={!out} onClick={() => void copyText(out)}>Copy</button>
              <button type="button" className="btn sm p" disabled={!out} onClick={() => saveFile(view === 'schema' ? 'schema.json' : 'types.ts', new Blob([out], { type: view === 'schema' ? 'application/json' : 'text/plain' }))}>Save</button>
            </div>
          </div>
          <div className="out mt10 mh520" role="region" aria-label="Generated code" tabIndex={0}>{out}</div>
        </div>
      </div>
    </div>
  );
}
