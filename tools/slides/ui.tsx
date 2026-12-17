'use client';
// Slide maker page: outline on the left, the deck on the right, regenerated on every change. The look is chosen for
// the whole deck; a slide's type changes only when its content does or the user picks one (design-around rules).
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile, takeHandText } from '@/core/handoff';
import { errorText } from '@/core/run';
import { FAMILIES as FAMILY_NAMES } from '@/engines/sitegen/recipes';
import { TwoLevelCache, idbStore } from '@/engines/cache/lru';
import { METRICS_VERSION } from '@/engines/text-layout/layout';
import { ENGINE_VERSION, FAMILIES, makeLook, type SlideLayout } from './deck';
import { PICKABLE, type SlideType } from './outline';
import { printHtml } from './print-html';
import { SlideSvg } from './render';
import { buildDeck, deckKeys, fileBase, MAX_BYTES, SAMPLE } from './tool';

const TYPE_NAMES: Record<SlideType, string> = { title: 'Title', section: 'Section', quote: 'Quote', number: 'Number', steps: 'Steps', list: 'List',
  comparison: 'Comparison', chart: 'Chart', image: 'Image', text: 'Text' };

/** The prompt the user can paste into an AI chat. Nothing is sent from here. */
/** Laid-out slides kept between edits (plan §10): memory, then IndexedDB on this device. Made on first use only. */
let cache: TwoLevelCache<SlideLayout[]> | null = null;
const layoutCache = () => (cache ??= new TwoLevelCache<SlideLayout[]>(`${ENGINE_VERSION}:${METRICS_VERSION}`, {
  memCap: 2_000_000, sizeOf: v => JSON.stringify(v).length, store: idbStore<SlideLayout[]>('localkit-slides'), storeKeep: 300,
}));

export const aiPrompt = (topic: string, audience: string, n: number) =>
  `Write an outline for a ${n}-slide presentation about: ${topic.trim() || '[topic]'}.\nAudience: ${audience.trim() || 'general'}.\n\n` +
  'Use exactly this format and nothing else:\n# Deck title\nOne-line subtitle\n\n## Slide title\nShort lines, or a list with - for points or 1. for steps.\n\n' +
  'You may use: a quote as ## "Quote" then a line — Name; one big number as ## 4,200 then a short label; a comparison as a Markdown table; ' +
  'a chart as a line "chart: bar" followed by a two-column table of labels and numbers; a line --- before a new section. ' +
  'Keep each slide short. Speaker notes go on lines starting with >.';

export default function SlideMaker({ name }: { name: string }) {
  const [text, setText] = useState(SAMPLE);
  const [format, setFormat] = useState<'markdown' | 'text' | 'csv'>('markdown');
  const [family, setFamily] = useState<(typeof FAMILIES)[number]>('minimal');
  const [dark, setDark] = useState(false);
  const [variant, setVariant] = useState(0);
  const [picks, setPicks] = useState<Record<string, SlideType>>({});
  const [pictures, setPictures] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<MsgState>(null);
  const [ai, setAi] = useState({ open: false, topic: '', audience: '', n: 8 });
  const outline = useDeferredValue(text);

  useEffect(() => {
    const t = takeHandText();
    if (t != null) { setText(t); return; }
    const f = takeHandFile(['text/', '.md', '.txt', '.csv']);
    if (f) void load(f);
  }, []);

  // Read this outline's saved layouts from the device before the first layout, so a reload reuses them (at most 300 ms).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let keys: string[] = [];
    try { keys = deckKeys(text, { format, look: makeLook(family, { dark, variant, seed: family }), types: picks }); } catch { /* laid out (and reported) below */ }
    void Promise.race([layoutCache().warm(keys), new Promise(r => setTimeout(r, 300))]).finally(() => setReady(true));
    // Only on the first visit: later edits read the memory level synchronously.
  }, []);

  const built = useMemo(() => {
    if (!ready) return null;
    try { return buildDeck(outline, { format, look: makeLook(family, { dark, variant, seed: family }), types: picks, cache: layoutCache() }); }
    catch (e) { return { error: errorText(e) } as const; }
  }, [ready, outline, format, family, dark, variant, picks]);

  async function load(f: File) {
    if (f.size > MAX_BYTES) { setMsg({ kind: 'err', text: 'Over 2 MB: too large for an outline.' }); return; }
    const n = f.name.toLowerCase();
    setFormat(n.endsWith('.csv') ? 'csv' : n.endsWith('.txt') ? 'text' : 'markdown');
    setText(await f.text());
    setPicks({});
  }

  function dropPicture(slideIndex: number, hasSlot: boolean, f: File | undefined) {
    if (!f || !f.type.startsWith('image/')) return;
    if (!hasSlot) { setMsg({ kind: 'warn', text: 'This slide has no place for a picture. Choose Image in the slide\'s type list to add one.' }); return; }
    const r = new FileReader();
    r.onload = () => { if (typeof r.result === 'string' && r.result.startsWith('data:image/')) setPictures(p => ({ ...p, [slideIndex]: r.result as string })); };
    r.readAsDataURL(f);
  }

  function save() {
    if (!built || 'error' in built) return;
    const html = printHtml(built.layout, built.deck.title, '', pictures);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    a.download = `${fileBase(built.deck.title)}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const prompt = aiPrompt(ai.topic, ai.audience, ai.n);
  return (
    <div className="page">
      <ToolHead name={name} sub="Write an outline, get a slide deck. Nothing leaves your device." badge="Preview" />
      <div className="work">
        <div className="card stack">
          <div className="row">
            <label>Format <select value={format} onChange={e => setFormat(e.target.value as typeof format)}>
              <option value="markdown">Markdown</option><option value="text">Plain text</option><option value="csv">CSV</option></select></label>
            <label className="btn sm">Open file<input type="file" accept=".md,.markdown,.txt,.csv,text/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} /></label>
            <button type="button" className="btn sm" aria-expanded={ai.open} onClick={() => setAi(a => ({ ...a, open: !a.open }))}>Write it with AI</button>
          </div>
          {ai.open ? (
            <div className="stack" role="group" aria-label="Write it with AI">
              <label>Topic <input value={ai.topic} onChange={e => setAi(a => ({ ...a, topic: e.target.value }))} /></label>
              <label>Audience <input value={ai.audience} onChange={e => setAi(a => ({ ...a, audience: e.target.value }))} /></label>
              <label>Slides <input type="number" min={3} max={30} value={ai.n} onChange={e => setAi(a => ({ ...a, n: Math.max(3, Math.min(30, Number(e.target.value) || 8)) }))} /></label>
              <textarea readOnly aria-label="Prompt" className="ta120" value={prompt} />
              <p className="note m0">Copy the prompt, paste it into ChatGPT or Claude yourself, then paste the answer below. Nothing is sent from this page.</p>
              <div className="row">
                <button type="button" className="btn sm" onClick={() => { void navigator.clipboard.writeText(prompt).then(() => setMsg({ kind: 'ok', text: 'Prompt copied.' })); }}>Copy prompt</button>
                <a className="btn sm" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT</a>
                <a className="btn sm" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Open Claude</a>
              </div>
            </div>
          ) : null}
          <textarea className="ta320" aria-label="Outline" spellCheck value={text} onChange={e => setText(e.target.value)} />
          <Msg m={msg} />
        </div>
        <div className="card stack">
          <div className="row">
            <label>Look <select value={family} onChange={e => { setFamily(e.target.value as typeof family); setVariant(0); }}>
              {FAMILIES.map(f => <option key={f} value={f}>{FAMILY_NAMES[f].name}</option>)}</select></label>
            <label><input type="checkbox" checked={dark} onChange={e => setDark(e.target.checked)} /> Dark</label>
            <button type="button" className="btn sm" onClick={() => setVariant(v => v + 1)}>Try another look</button>
            <button type="button" className="btn sm primary" disabled={!built || 'error' in built} onClick={save}>Save HTML deck</button>
          </div>
          {!built ? null : 'error' in built ? <p className="note m0" role="alert">{built.error}</p> : (
            <>
              {built.findings.length ? <p className="note m0" role="status">{built.findings.length} {built.findings.length === 1 ? 'check needs' : 'checks need'} a look: {built.findings.slice(0, 3).map(f => `slide ${f.slide}, ${f.detail}`).join('; ')}</p> : null}
              <ol className="slides" aria-label="Slides">
                {built.layout.slides.map((s, k) => {
                  const pos = s.type === 'title' ? -1 : built.slides.slice(0, s.index).filter(x => x.type !== 'title').length;
                  const hasSlot = s.items.some(i => i.kind === 'picture');
                  return (
                    <li key={k} className="stack" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); dropPicture(s.index, hasSlot, e.dataTransfer.files[0]); }}>
                      <SlideSvg s={s} acc={built.layout.palette.acc} label={`Slide ${k + 1}`} picture={pictures[s.index]} />
                      {s.part[0] === 1 && s.type !== 'title' ? (
                        <label className="sub">Slide {k + 1} type <select value={s.type} onChange={e => setPicks(p => ({ ...p, [String(pos)]: e.target.value as SlideType }))}>
                          {PICKABLE.map(t => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></label>
                      ) : <span className="sub">Slide {k + 1}</span>}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
