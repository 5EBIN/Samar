'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandText } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText } from '@/core/save';
import routes from '@/manifest/routes.json';
import { KINDS, redact, RULES, SAMPLE, type Kind } from './tool';

export default function PiiRedactor({ name }: { name: string }) {
  const router = useRouter();
  const [text, setText] = useState(SAMPLE);
  const [on, setOn] = useState<Kind[]>([...KINDS]);
  // The sample renders on the server, so nothing moves when the page starts; handed text replaces it (vitals gate, 12-14).
  useEffect(() => { const h = takeHandText(); if (h != null) setText(h); }, []);
  const r = useMemo(() => { try { return { ok: redact(text, on) } as const; } catch (e) { return { err: errorText(e) } as const; } }, [text, on]);
  const toggle = (k: Kind) => setOn(on.includes(k) ? on.filter(x => x !== k) : KINDS.filter(x => x === k || on.includes(x)));
  const parts = r.ok ? r.ok.text.split(/(\[(?:KEY|JWT|EMAIL|IBAN|CARD|PHONE|IP)_\d+\])/) : [];

  return (
    <div className="page">
      <ToolHead name={name} sub="Replace personal data and secrets with placeholders like [EMAIL_1] before sending text to an AI model. Hidden characters are removed too. Automated detection can miss items. Review the output before sharing." />
      <div className="two">
        <div className="card">
          <label htmlFor="pt">Your text</label>
          <textarea id="pt" value={text} onChange={e => setText(e.target.value)} />
          <div className="chips mt12">
            {RULES.map(([k, label]) => <button key={k} type="button" className={on.includes(k) ? 'chip on' : 'chip'} aria-pressed={on.includes(k)} onClick={() => toggle(k)}>{label}</button>)}
          </div>
        </div>
        <div className="card">
          <div className="spread">
            <h3 className="m0">Safe to paste</h3>
            <div className="row">
              <button type="button" className="btn sm" disabled={!r.ok} onClick={() => r.ok && void copyText(r.ok.text)}>Copy</button>
              <button type="button" className="btn sm" disabled={!r.ok} onClick={() => { if (r.ok) { putHand({ text: r.ok.text }); router.push(routes.tokens); } }}>Count tokens</button>
            </div>
          </div>
          {r.err && <div className="msg err mt10" role="alert">{r.err}</div>}
          <div role="region" className="out mt10" aria-label="Redacted text" tabIndex={0}>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}</div>
          {r.ok?.notes.length ? <ul className="msg warn mt10" role="status">{r.ok.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
          {r.ok && (
            <div className="stats mt12">
              {RULES.filter(([k]) => on.includes(k)).map(([k, label]) => <div key={k} className="stat"><span>{label}</span><b>{r.ok.counts[k]}</b></div>)}
              <div className="stat"><span>Hidden characters</span><b>{r.ok.hidden}</b></div>
            </div>
          )}
        </div>
      </div>
      <p className="note">Sample text with fake data. The rules match patterns, so check the result: names and street addresses are not found yet. The same value gets the same placeholder each time.</p>
    </div>
  );
}
