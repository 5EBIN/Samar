'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandText } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText } from '@/core/save';
import routes from '@/manifest/routes.json';
import Msg from '@/components/ui/Msg';
import { check, NOT_ENGLISH, notEnglish, SAMPLE, structure } from './tool';

const PILL = { Strong: 'ok', 'Needs work': 'warn', Vague: 'bad' } as const;

export default function PromptLinter({ name }: { name: string }) {
  const router = useRouter();
  const [text, setText] = useState(SAMPLE);
  // The sample renders on the server, so nothing moves when the page starts; handed text replaces it (vitals gate, 12-14).
  useEffect(() => { const h = takeHandText(); if (h != null) setText(h); }, []);
  const r = useMemo(() => { try { return { ok: check(text) } as const; } catch (e) { return { err: errorText(e) } as const; } }, [text]);
  const skeleton = structure(text);

  return (
    <div className="page">
      <ToolHead name={name} sub="Nine rules that most often separate a vague prompt from a reliable one. Same text, same score: no AI involved." />
      <div className="work">
        <div className="card">
          <label htmlFor="lt">Prompt</label>
          <textarea id="lt" value={text} onChange={e => setText(e.target.value)} />
          <h3 className="mt14">Suggested structure</h3>
          <div role="region" className="out" aria-label="Suggested structure" tabIndex={0}>{skeleton}</div>
          <div className="row mt10">
            <button type="button" className="btn sm" onClick={() => void copyText(skeleton)}>Copy structure</button>
            <button type="button" className="btn sm" disabled={!text.trim()} onClick={() => { putHand({ text }); router.push(routes.tokens); }}>Count tokens</button>
          </div>
        </div>
        <div className="card">
          {r.err && <div className="msg err" role="alert">{r.err}</div>}
          {/* An empty box gets no score: there is nothing to judge yet. */}
          {r.ok && !text.trim() && <p className="sub m0">Type or paste a prompt to see its score.</p>}
          {r.ok && text.trim() && notEnglish(text) && <Msg m={{ kind: 'warn', text: NOT_ENGLISH }} />}
          {r.ok && text.trim() && (
            <>
              <div className="spread" aria-live="polite">
                <div><span className="big">{r.ok.score}</span><span className="faint"> /100</span></div>
                <span className={`pill ${PILL[r.ok.verdict]}`}>{r.ok.verdict}</span>
              </div>
              <ul className="rules mt12">
                {r.ok.results.map(({ rule, ok }) => (
                  <li key={rule.name}>
                    <div className="spread"><b>{rule.name}</b><span className={`pill ${ok ? 'ok' : 'bad'}`}>{ok ? 'Pass' : 'Fix'}</span></div>
                    <div className="dim small">{ok ? rule.pass : rule.fix}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
