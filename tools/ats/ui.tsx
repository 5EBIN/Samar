'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Bar from '@/components/ui/Bar';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandFile } from '@/core/handoff';
import { browserCtx, errorText, readFiles } from '@/core/run';
import routes from '@/manifest/routes.json';
import { analyse, ats, checkLength, missingInput, meaningSims, parseWarnings, resumeText, SAMPLE_JOB, SAMPLE_RESUME } from './tool';

const MODEL_MB = 31;
const MATCH = { Strong: 'ok', Partial: 'warn', Missing: 'bad' } as const;
const VERDICT = { 'Strong fit': 'ok', 'Partial fit': 'warn', 'Weak fit': 'bad' } as const;

export default function AtsChecker({ name }: { name: string }) {
  const router = useRouter();
  const [resume, setResume] = useState(SAMPLE_RESUME);
  const [job, setJob] = useState(SAMPLE_JOB);
  const [parsed, setParsed] = useState<MsgState>(null);
  const [meaning, setMeaning] = useState(false);
  const [sims, setSims] = useState<{ key: string; v: number[][] } | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);
  const inputsRef = useRef<HTMLDivElement>(null);
  // The phone score bar shows only while neither the two text boxes nor the score is on screen, so it never sits over
  // the job description you are scrolling through (real-world pass, 390 px).
  const [onScreen, setOnScreen] = useState({ inputs: true, score: false });
  useEffect(() => {
    const els = [inputsRef.current, scoreRef.current];
    if (!els[0] || !els[1] || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(es => setOnScreen(v => {
      const n = { ...v };
      for (const e of es) { if (e.target === els[0]) n.inputs = e.isIntersecting; else n.score = e.isIntersecting; }
      return n;
    }));
    els.forEach(e => io.observe(e!));
    return () => io.disconnect();
  });

  const load = async (f: File) => {
    setParsed({ kind: 'warn', text: 'Reading…' });
    try {
      const [inf] = await readFiles([f]);
      if (inf!.size > ats.limits.maxBytes) throw new Error('Resumes over 20 MB are too large.');
      const t = await resumeText(browserCtx, inf!);
      setResume(t);
      const w = parseWarnings(t);
      setParsed({ kind: w.length ? 'warn' : 'ok', text: w.length ? w.join(' ') : 'Parsed cleanly: this is the text an ATS will see.' });
    } catch (e) { setParsed({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => { const f = takeHandFile(ats.accepts); if (f) void load(f); }, []);

  // The meaning model runs on the current text; the overlap score shows meanwhile, and whenever the text changes.
  const key = resume + '\u0000' + job;
  useEffect(() => {
    if (!meaning || sims?.key === key) return;
    let live = true;
    const t = setTimeout(async () => {
      setBusy(`Loading the meaning model (about ${MODEL_MB} MB, once)…`);
      try { const v = await meaningSims(browserCtx, resume, job); if (live) { setSims({ key, v }); setMsg(null); } }
      catch (e) { if (live) { setMsg({ kind: 'err', text: errorText(e) }); setMeaning(false); } }
      if (live) setBusy('');
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [meaning, key, resume, job, sims?.key]);

  const missing = missingInput(resume, job);
  const r = useMemo(() => {
    try {
      checkLength(resume, job);
      if (missingInput(resume, job)) return {} as { ok?: undefined; err?: undefined };
      return { ok: analyse(resume, job, meaning && sims?.key === key ? sims.v : undefined) } as const; }
    catch (e) { return { err: errorText(e) } as const; }
  }, [resume, job, meaning, sims, key]);
  const rep = r.ok;

  return (
    <div className="page">
      <ToolHead name={name} sub="See what parsing software reads, which requirements your experience covers, and a score that shows its working. Your resume never leaves this tab." />
      <div className="two" ref={inputsRef}>
        <div className="card">
          <div className="spread">
            <label htmlFor="ar" className="m0">Resume</label>
            <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>Load PDF or .txt</button>
            <input ref={fileRef} type="file" accept=".pdf,.txt,.md" hidden aria-label={`${name}: resume file`} onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
          </div>
          <textarea id="ar" className="ta260 mt8" value={resume} onChange={e => setResume(e.target.value)} />
          <Msg m={parsed} />
        </div>
        <div className="card">
          <label htmlFor="aj">Job description</label>
          <textarea id="aj" className="ta260" value={job} onChange={e => setJob(e.target.value)} />
          <label className="ck mt10"><input type="checkbox" checked={meaning} onChange={e => setMeaning(e.target.checked)} /> Match requirements by meaning too (blink-8M, about {MODEL_MB} MB the first time)</label>
          {busy && <p className="note" aria-live="polite">{busy}</p>}
          <Msg m={msg} />
        </div>
      </div>
      {r.err && <div className="msg err mt14" role="alert">{r.err}</div>}
      {missing && !r.err && <p className="sub mt14">{missing}</p>}
      {rep && (
        <>
          <div className="minibar" hidden={onScreen.inputs || onScreen.score}><span>Score {rep.score}/100</span><button type="button" onClick={() => scoreRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>See breakdown</button></div>
          <div className="work mt16">
            <div className="card">
              <div className="spread" aria-live="polite">
                <div><span className="big" ref={scoreRef}>{rep.score}</span><span className="faint"> /100</span></div>
                <span className={`pill ${VERDICT[rep.verdict]}`}>{rep.verdict}</span>
              </div>
              <div className="mt10">
                {rep.parts.map(p => (
                  <div key={p.name}>
                    <div className="mt"><b>{p.name}</b><Bar percent={Math.max(p.share * 100, 1)} label={p.name} /><span>{p.points}/{p.weight}</span></div>
                    <div className="why">{p.why}</div>
                  </div>
                ))}
              </div>
              <p className="note mt10">Same input, same score. It measures fit to this posting, not your chance of being hired; recruiters still read the resume.</p>
            </div>
            <div className="card">
              <h3>Keywords</h3>
              {rep.keywords.hit.length + rep.keywords.miss.length ? (
                <div>
                  {rep.keywords.hit.map(k => <span key={'h' + k} className="tag hit">✓ {k}</span>)}
                  {rep.keywords.miss.map(k => <span key={'m' + k} className="tag miss">✗ {k}</span>)}
                </div>
              ) : <p className="sub">Paste a job description to compare keywords.</p>}
              <p className="note mt8">Add a missing keyword only if it is true for you.</p>
            </div>
          </div>
          <div className="card mt16">
            <h2>Requirement coverage</h2>
            <p className="sub m0b10">Each requirement matched to your closest line by shared words and skills{rep.meaning ? ', and by meaning with a small model that runs in this tab' : ''}.</p>
            <div className="scroll">
              <table className="covt">
                <thead><tr><th>Requirement</th><th>Best evidence in resume</th><th>Match</th></tr></thead>
                <tbody>
                  {rep.coverage.length ? rep.coverage.map((c, i) => (
                    <tr key={i}><td className="w200" data-l="Requirement">{c.requirement}</td><td className="w200 dim" data-l="Best evidence">{c.evidence ?? '—'}</td><td data-l="Match"><span className={`pill ${MATCH[c.match]}`}>{c.match}</span>{c.match !== 'Missing' && c.by === 'meaning' && <span className="dim small"> by meaning</span>}</td></tr>
                  )) : <tr><td colSpan={3} className="sub">No requirement lines found. Put each requirement on its own line.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card mt16">
            <div className="spread">
              <h2 className="m0">Bullet check</h2>
              <button type="button" className="btn sm" onClick={() => { putHand({ prompt: { id: 'resume' } }); router.push(routes.prompts); }}>Rewrite bullets with a prompt</button>
            </div>
            <div className="mt8">
              {rep.bullets.length ? rep.bullets.map((b, i) => (
                <div key={i} className="bullet">
                  <div>{b.text}</div>
                  <div className="mt4">
                    <span className={`tag ${b.strongVerb ? 'hit' : 'miss'}`}>{b.strongVerb ? 'Strong verb' : 'Weak opening verb'}</span>
                    <span className={`tag ${b.hasNumber ? 'hit' : 'miss'}`}>{b.hasNumber ? 'Has a number' : 'No metric'}</span>
                    {b.words > 28 && <span className="tag miss">Long: {b.words} words</span>}
                  </div>
                </div>
              )) : <p className="sub">No bullets found. Start bullet lines with “-” or “•”.</p>}
            </div>
          </div>
        </>
      )}
      <p className="note">Sample resume and job description. Scoring is deterministic code, adapted from the weighting idea in the open-source Resume Matcher (Apache-2.0).</p>
    </div>
  );
}
