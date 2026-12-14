'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandPrompt } from '@/core/handoff';
import { copyText } from '@/core/save';
import { PROMPTS } from '@/lib/prompts';
import routes from '@/manifest/routes.json';
import { BIG_VARS, CATEGORIES, fillParts, fit, loopScript, ROLES, search, shownPrompt } from './tool';

const STARS = 'stars';
/** Starred template ids, kept in this browser only (as in the demo). Anything that is not a list of known ids is ignored. */
function readStars(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STARS) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && PROMPTS.some(p => p.id === x)) : [];
  } catch { return []; }
}
const n = (x: number) => x.toLocaleString('en');

export default function PromptLibrary({ name }: { name: string }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [role, setRole] = useState<string | null>(null);
  const [onlyStars, setOnlyStars] = useState(false);
  const [stars, setStars] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(PROMPTS[0]!.id);
  const [values, setValues] = useState<Record<string, string>>({});
  const ed = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStars(readStars());
    const h = takeHandPrompt();
    if (h?.id && PROMPTS.some(x => x.id === h.id)) setSel(h.id);
    if (h?.q) setQ(h.q.slice(0, 200));
  }, []);
  const toggleStar = (id: string) => {
    const next = stars.includes(id) ? stars.filter(x => x !== id) : [...stars, id];
    setStars(next);
    try { localStorage.setItem(STARS, JSON.stringify(next)); } catch { /* storage blocked: stars last this page only */ }
  };

  const list = useMemo(() => search({ q, category, role, starred: onlyStars ? stars : null }), [q, category, role, onlyStars, stars]);
  // When a filter or search hides the selected template, the editor follows the list (shownPrompt).
  const shown = shownPrompt(sel, list);
  useEffect(() => { if (shown !== sel) { setSel(shown); setValues({}); } }, [shown, sel]);
  const p = shown ? PROMPTS.find(x => x.id === shown) ?? null : null;
  const parts = useMemo(() => (p ? fillParts(p.body, values) : []), [p, values]);
  const text = parts.map(x => x.text).join(''), f = fit(text);
  const pick = (id: string) => { setSel(id); setValues({}); if (window.innerWidth < 1080) ed.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const clear = () => { setCategory('All'); setRole(null); setOnlyStars(false); setQ(''); };

  return (
    <div className="page">
      <ToolHead name={name} sub="Find a template, fill the blanks, check it fits your model, copy. What you type never leaves this tab." badge={`${PROMPTS.length} templates`} />
      <div className="starters">
        {ROLES.map(([id, label, hint]) => (
          <button key={id} type="button" className={role === id ? 'st on' : 'st'} aria-pressed={role === id} onClick={() => setRole(role === id ? null : id)}>{label}<span>{hint}</span></button>
        ))}
      </div>
      <div className="lib">
        <div className="card">
          <input className="field" placeholder="Search: cold email, sql, loop…" aria-label="Search templates" value={q} onChange={e => setQ(e.target.value)} />
          <div className="chips mt12">
            {CATEGORIES.map(c => <button key={c} type="button" className={category === c && !onlyStars ? 'chip on' : 'chip'} aria-pressed={category === c && !onlyStars} onClick={() => { setCategory(c); setOnlyStars(false); }}>{c}</button>)}
            <button type="button" className={onlyStars ? 'chip on' : 'chip'} aria-pressed={onlyStars} onClick={() => setOnlyStars(!onlyStars)}>★ Starred</button>
          </div>
          <div className="plist">
            {list.length ? list.map(t => (
              <div key={t.id} className={t.id === sel ? 'pc on' : 'pc'}>
                <button type="button" className="pcb" aria-current={t.id === sel} onClick={() => pick(t.id)}><b>{t.title}</b></button>
                <button type="button" className={stars.includes(t.id) ? 'star on' : 'star'} aria-pressed={stars.includes(t.id)} aria-label={`Star ${t.title}`} onClick={() => toggleStar(t.id)}>{stars.includes(t.id) ? '★' : '☆'}</button>
                <p>{t.category} · {t.models.join(', ')} · ≈{n(fit(t.body).gen)} tokens</p>
              </div>
            )) : <p className="sub">No templates match. <button type="button" className="btn sm" onClick={clear}>Clear filters</button></p>}
          </div>
        </div>
        <div className="card" ref={ed}>
          {!p ? <>
            <h2>No template selected</h2>
            <p className="sub">No template matches the filters. Clear them to pick one.</p>
            <div className="row mt12">
              <button type="button" className="btn p" disabled>Copy prompt</button>
              <button type="button" className="btn" disabled>Count tokens</button>
            </div>
          </> : <>
          <h2>{p.title}</h2>
          <div>{[p.category, ...p.tags].map(t => <span key={t} className="tag">{t}</span>)}</div>
          <div className="vars">
            {p.variables.map(v => (
              <div key={`${p.id}:${v}`}>
                <label htmlFor={`v_${v}`}>{v.replace(/_/g, ' ')}</label>
                {BIG_VARS.has(v)
                  ? <textarea id={`v_${v}`} className="field ta90" value={values[v] ?? ''} onChange={e => setValues({ ...values, [v]: e.target.value })} />
                  : <input id={`v_${v}`} className="field" value={values[v] ?? ''} onChange={e => setValues({ ...values, [v]: e.target.value })} />}
              </div>
            ))}
          </div>
          <div role="region" className="out" aria-label="Filled prompt" tabIndex={0}>{parts.map((x, i) => (x.hole ? <mark key={i}>{x.text}</mark> : <span key={i}>{x.text}</span>))}</div>
          <div className="fit">
            <div><b>≈{n(f.gen)} tokens</b><br />generic · likely {n(f.lo)}–{n(f.hi)}</div>
            <div><b>{n(f.chars)} characters</b><br />{n(f.words)} words</div>
          </div>
          <div className="row mt12">
            <button type="button" className="btn p" onClick={() => void copyText(text)}>Copy prompt</button>
            <button type="button" className="btn" onClick={() => { putHand({ text }); router.push(routes.tokens); }}>Count tokens</button>
          </div>
          {p.loop && (
            <details className="more" open>
              <summary>How to run this loop</summary>
              <p className="sub mt8">Save the prompt as LOOP.md. State lives in {p.loop}, so each run continues where the last stopped.</p>
              <div className="out small" tabIndex={0}>{loopScript(p.loop)}</div>
              <p className="sub">In a chat app: paste it, attach the state file, repeat until STATUS: COMPLETE. Based on the Ralph and Self-Refine patterns.</p>
            </details>
          )}
          <details className="more">
            <summary>Example output</summary>
            <div className="out mt10" tabIndex={0}>{p.example_output}</div>
          </details>
          </>}
        </div>
      </div>
      <p className="note">Search ranks by keyword: title first, then tags, then the template text. Stars stay in this browser.</p>
    </div>
  );
}
