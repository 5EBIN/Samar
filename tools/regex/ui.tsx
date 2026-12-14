'use client';
import { useEffect, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { FLAGS, MAX_MATCHES, type MatchResult } from './match';
import { runRegex, SAMPLE_P, SAMPLE_T } from './tool';

const NAMES: Record<string, string> = { g: 'global', i: 'ignore case', m: 'multiline', s: 'dot all', u: 'unicode' };

export default function RegexTester({ name }: { name: string }) {
  const [p, setP] = useState(SAMPLE_P);
  const [t, setT] = useState(SAMPLE_T);
  const [fl, setFl] = useState<ReadonlySet<string>>(new Set(['g', 'i']));
  const [r, setR] = useState<(MatchResult & { t: string }) | null>(null);
  useEffect(() => {
    const flags = FLAGS.filter(f => fl.has(f)).join('');
    const run = runRegex(p, flags, t);
    let live = true;
    void run.done.then(x => { if (live) setR({ ...x, t }); });
    return () => { live = false; run.cancel(); };
  }, [p, t, fl]);

  const toggle = (f: string) => setFl(s => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; });
  const ok = r && 'o' in r ? r : null;
  const parts: React.ReactNode[] = [];
  if (ok) {
    let last = 0;
    ok.o.forEach((m, k) => { parts.push(ok.t.slice(last, m.i), <mark key={k}>{m.v}</mark>); last = m.i + m.v.length; });
    parts.push(ok.t.slice(last));
  }

  return (
    <div className="page">
      <ToolHead name={name} sub="Live matches and capture groups. Runs in a worker with a time limit, so a runaway pattern can't freeze the page." />
      <div className="work">
        <div className="card stack">
          <div className="row nowrap"><span className="rxslash">/</span><input className="field mono" aria-label="Pattern" spellCheck={false} value={p} onChange={e => setP(e.target.value)} /><span className="rxslash">/</span></div>
          <div className="chips" role="group" aria-label="Flags">
            {FLAGS.map(f => <button key={f} type="button" className={`chip${fl.has(f) ? ' on' : ''}`} aria-pressed={fl.has(f)} onClick={() => toggle(f)}>{f} · {NAMES[f]}</button>)}
          </div>
          <textarea className="mono" aria-label="Test text" spellCheck={false} value={t} onChange={e => setT(e.target.value)} />
          <div className="out" role="region" aria-label="Highlighted matches" tabIndex={0}>{ok ? parts : r?.t ?? t}</div>
        </div>
        <div className="card">
          <div className="spread"><h3 className="m0">Matches</h3><span className="tag" aria-label="Match count">{ok ? `${ok.o.length}${ok.more ? '+' : ''}` : 0}</span></div>
          {r && 'err' in r && <div className="msg err mt10" role="alert">{r.err}</div>}
          {ok?.more && <p className="note">Showing the first {MAX_MATCHES} matches.</p>}
          <div className="scroll">
            <table>
              <thead><tr><th>#</th><th>Match</th><th>Groups</th></tr></thead>
              <tbody>
                {ok?.o.map((m, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td className="mono">{m.v}</td>
                    <td className="mono dim">{m.g.map((g, j) => <div key={j}>${j + 1}: {g ?? ''}</div>)}{m.n && Object.entries(m.n).map(([k, v]) => <div key={k}>{k}: {v ?? ''}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="more">
            <summary>Quick reference</summary>
            <div className="out mt8 small13" tabIndex={0}>{'\\d digit   \\w word   \\s space   .  any\n*  0+   +  1+   ?  0-1   {2,4} range\n^ start   $ end   \\b word edge\n(x) group   (?:x) no capture   a|b either'}</div>
          </details>
        </div>
      </div>
    </div>
  );
}
