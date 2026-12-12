'use client';
import { useMemo, useState } from 'react';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { errorText } from '@/core/run';
import { copyText } from '@/core/save';
import { b64decode, b64encode, decodeJwt, SAMPLES, urlCode, type Dir, type Mode } from './tool';

const STATUS = { expired: ['bad', 'Expired'], valid: ['ok', 'Not expired'], 'not-yet': ['warn', 'Not valid yet'] } as const;

export default function Decoder({ name }: { name: string }) {
  const [mode, setMode] = useState<Mode>('jwt');
  const [dir, setDir] = useState<Dir>('dec');
  const [text, setText] = useState<string>(SAMPLES.jwt);
  const r = useMemo(() => {
    const v = text.trim();
    try {
      if (mode === 'jwt') return { jwt: decodeJwt(v) };
      if (mode === 'b64') return { out: dir === 'enc' ? b64encode(v) : b64decode(v), params: [] as [string, string][] };
      const u = urlCode(v, dir);
      return { out: u.text, params: u.params };
    } catch (e) { return { err: errorText(e) }; }
  }, [mode, dir, text]);
  const setM = (m: Mode) => { setMode(m); setDir(m === 'jwt' ? 'dec' : 'enc'); setText(SAMPLES[m]); };
  const swap = () => { if (r.out === undefined) return; setText(r.out); setDir(d => (d === 'enc' ? 'dec' : 'enc')); };

  return (
    <div className="page">
      <ToolHead name={name} sub="JWTs, Base64 and URL encoding. Tokens stay in this tab, which matters because pasting them into random sites leaks sessions." />
      <div className="mb14"><Seg label="Kind" value={mode} onChange={setM} options={[['jwt', 'JWT'], ['b64', 'Base64'], ['url', 'URL']] as const} /></div>
      <div className="two">
        <div className="card">
          <label htmlFor="di">{mode === 'jwt' ? 'Token' : 'Text'}</label>
          <textarea id="di" className="mono" spellCheck={false} value={text} onChange={e => setText(e.target.value)} />
          {mode !== 'jwt' && (
            <div className="row mt10">
              <Seg label="Direction" value={dir} onChange={setDir} options={[['enc', 'Encode'], ['dec', 'Decode']] as const} />
              <button type="button" className="btn sm" disabled={r.out === undefined} onClick={swap}>Use result as input</button>
            </div>
          )}
        </div>
        <div className="card">
          {r.err ? <div className="msg err" role="alert">{r.err}</div> : r.jwt ? (
            <>
              <div className="spread"><h3 className="m0">Payload</h3>{r.jwt.status && <span className={`pill ${STATUS[r.jwt.status][0]}`}>{STATUS[r.jwt.status][1]}</span>}</div>
              <div className="out mt8" role="region" aria-label="Payload" tabIndex={0}>{JSON.stringify(r.jwt.payload, null, 2)}</div>
              <h3 className="mt14">Header</h3>
              <div className="out" role="region" aria-label="Header" tabIndex={0}>{JSON.stringify(r.jwt.header, null, 2)}</div>
              {r.jwt.times.length > 0 && (
                <div className="scroll mt10"><table><tbody>{r.jwt.times.map(([k, v]) => <tr key={k}><td><b>{k}</b></td><td>{new Date(v * 1000).toLocaleString()}</td></tr>)}</tbody></table></div>
              )}
              <div className="msg warn">Signature not verified. Decoding shows contents; it does not prove the token is genuine.</div>
            </>
          ) : (
            <>
              <div className="spread"><h3 className="m0">{mode === 'b64' ? (dir === 'enc' ? 'Base64' : 'Decoded text') : dir === 'enc' ? 'Encoded' : 'Decoded'}</h3><button type="button" className="btn sm" onClick={() => void copyText(r.out ?? '')}>Copy</button></div>
              <div className="out mt8" role="region" aria-label="Result" tabIndex={0}>{r.out}</div>
              {r.params && r.params.length > 0 && (
                <>
                  <h3 className="mt14">Query parameters</h3>
                  <div className="scroll"><table><tbody>{r.params.map(([k, v], i) => <tr key={i}><td><b>{k}</b></td><td className="mono">{v}</td></tr>)}</tbody></table></div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
