'use client';
import { useCallback, useEffect, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { errorText } from '@/core/run';
import { copyText } from '@/core/save';
import { makeChars, makeWords, MAX_LEN, MAX_WORDS, MIN_LEN, MIN_WORDS, strengthWord, type Made, type SetId } from './tool';

const OPTS: [SetId, string][] = [['up', 'Uppercase A–Z'], ['lo', 'Lowercase a–z'], ['nu', 'Digits 0–9'], ['sy', 'Symbols !@#']];

export default function PasswordGenerator({ name }: { name: string }) {
  const [mode, setMode] = useState<'chars' | 'words'>('chars');
  const [len, setLen] = useState(20);
  const [words, setWords] = useState(6);
  const [sets, setSets] = useState<SetId[]>(['up', 'lo', 'nu', 'sy']);
  // Empty until the page runs: a password must never be made at build time and shipped in the HTML.
  const [made, setMade] = useState<Made | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);

  const gen = useCallback(() => {
    try { setMade(mode === 'chars' ? makeChars(len, sets) : makeWords(words)); setMsg(null); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  }, [mode, len, sets, words]);
  useEffect(gen, [gen]);
  const toggle = (s: SetId, on: boolean) => setSets(x => on ? [...x, s] : x.filter(y => y !== s));

  return (
    <div className="page">
      <ToolHead name={name} sub="Made with your browser's cryptographic random generator. Nothing is stored or sent." />
      <div className="work">
        <div className="card">
          <div className="out f20 mh60" aria-live="polite" aria-label="Password" role="status" tabIndex={0}>{made?.password ?? ''}</div>
          <div className="stats mt12">
            <div className="stat"><span>Length</span><b>{made?.password.length ?? '–'}</b></div>
            <div className="stat"><span>Entropy</span><b>{made ? `${Math.round(made.bits)} bits` : '–'}</b></div>
            <div className="stat"><span>Strength</span><b>{made ? strengthWord(made.bits) : '–'}</b></div>
          </div>
          <div className="row mt14">
            <button type="button" className="btn p" onClick={gen}>New password</button>
            <button type="button" className="btn" disabled={!made} onClick={() => made && void copyText(made.password)}>Copy</button>
          </div>
          <Msg m={msg} />
        </div>
        <div className="card">
          <div className="mb12"><Seg label="Kind" value={mode} onChange={setMode} options={[['chars', 'Characters'], ['words', 'Passphrase']] as const} /></div>
          {mode === 'chars' ? <>
            <label htmlFor="len">Length <span>{len} characters</span></label>
            <input type="range" id="len" min={MIN_LEN} max={MAX_LEN} value={len} onChange={e => setLen(+e.target.value)} />
            {OPTS.map(([id, label]) => (
              <label className="ck" key={id}><input type="checkbox" checked={sets.includes(id)} onChange={e => toggle(id, e.target.checked)} /> {label}</label>
            ))}
            <p className="note">Look-alike characters (0/O, 1/l) are left out. Every ticked kind appears at least once.</p>
          </> : <>
            <label htmlFor="wn">Words <span>{words} words</span></label>
            <input type="range" id="wn" min={MIN_WORDS} max={MAX_WORDS} value={words} onChange={e => setWords(+e.target.value)} />
            <p className="note">Random words from a list of plain English words, then a number. Easier to type and remember.</p>
          </>}
        </div>
      </div>
    </div>
  );
}
