'use client';
// "Make available offline" for a tool's large model files (Sebin's offline rules): shows the download size first,
// downloads in parallel parts with progress and Cancel, checks each sha256, keeps the files in the Cache API and asks
// the browser to keep them. Large models are fetched only through this button.
import { useEffect, useRef, useState } from 'react';
import Bar from '@/components/ui/Bar';
import Msg, { type MsgState } from '@/components/ui/Msg';
import { fetchModel, modelsCached, type ModelFile } from '@/core/model-store';
import { requestPersist } from '@/core/offline';
import { mb } from '@/lib/bytes';

export default function MakeOffline({ files, what }: { files: Required<ModelFile>[]; what: string }) {
  const total = files.reduce((n, f) => n + f.size, 0);
  const [state, setState] = useState<'checking' | 'idle' | 'busy' | 'saved'>('checking');
  const [pct, setPct] = useState(0);
  const [m, setM] = useState<MsgState>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => { void modelsCached(files).then(ok => setState(ok ? 'saved' : 'idle')); }, [files]);

  async function go() {
    const c = new AbortController(); ctl.current = c;
    setState('busy'); setM(null); setPct(0);
    const done = new Map<string, number>();
    try {
      for (const f of files) {
        await fetchModel(f, { signal: c.signal, onProgress: d => { done.set(f.url, d); setPct((100 * [...done.values()].reduce((a, b) => a + b, 0)) / total); } });
      }
      await requestPersist();
      setState('saved'); setM({ kind: 'ok', text: `${what} is saved on this device and works offline.` });
    } catch (e) {
      setState('idle');
      setM(c.signal.aborted ? { kind: 'warn', text: 'Download cancelled. Nothing was kept that failed its check.' }
        : { kind: 'err', text: e instanceof Error && /integrity/.test(e.message) ? 'A file did not pass its integrity check, so it was not kept. Try again.' : 'The download did not finish. Check your connection and try again.' });
    } finally { ctl.current = null; }
  }

  if (state === 'checking') return null;
  return (
    <div className="mt14" data-make-offline={state}>
      {state === 'saved' ? <p><span className="pill ok">Saved on this device</span></p>
        : state === 'busy' ? (
          <>
            <Bar percent={pct} label={`Downloading ${what}`} />
            <button className="btn sm mt6" type="button" onClick={() => ctl.current?.abort()}>Cancel</button>
          </>
        ) : <button className="btn p" type="button" onClick={go}>Make available offline ({mb(total)} download)</button>}
      <Msg m={m} />
    </div>
  );
}
