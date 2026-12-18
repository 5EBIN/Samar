'use client';
// Slide maker page: outline on the left, the deck on the right, regenerated on every change. The look is chosen for
// the whole deck; a slide's type changes only when its content does or the user picks one (design-around rules).
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile, takeHandText } from '@/core/handoff';
import { browserCtx, errorText } from '@/core/run';
import { FAMILIES as FAMILY_NAMES } from '@/engines/sitegen/recipes';
import { TwoLevelCache, idbStore } from '@/engines/cache/lru';
import { METRICS_VERSION } from '@/engines/text-layout/layout';
import { brandColour, ENGINE_VERSION, FAMILIES, makeLook, type DeckLayout, type SlideLayout } from './deck';
import { PICKABLE, type SlideType } from './outline';
import { printHtml } from './print-html';
import { SlideSvg } from './render';
import { plainToMarkdown, type Hints } from './plain';
import { meaningHints } from './plain-meaning';
import { applyMoves, clampMove, moveGroups, slideMoveKey, type Moves } from './move';
import { buildDeck, deckKeys, fileBase, MAX_BYTES, SAMPLE } from './tool';
import { cropTo, SLOT_TYPES, slotFileError } from '../slots';

const TYPE_NAMES: Record<SlideType, string> = { title: 'Title', section: 'Section', quote: 'Quote', number: 'Number', steps: 'Steps', list: 'List',
  comparison: 'Comparison', chart: 'Chart', image: 'Image', text: 'Text' };

/** The prompt the user can paste into an AI chat. Nothing is sent from here. */
/** Laid-out slides kept between edits (plan §10): memory, then IndexedDB on this device. Made on first use only. */
let cache: TwoLevelCache<SlideLayout[]> | null = null;
const layoutCache = () => (cache ??= new TwoLevelCache<SlideLayout[]>(`${ENGINE_VERSION}:${METRICS_VERSION}`, {
  memCap: 2_000_000, sizeOf: v => JSON.stringify(v).length, store: idbStore<SlideLayout[]>('localkit-slides'), storeKeep: 300,
}));

/** A picture as a JPEG data URL, at most 1920 px wide. */
async function toJpeg(f: File): Promise<string> {
  const bmp = await createImageBitmap(f), k = Math.min(1, 1920 / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.9);
}

/** A picture cropped to a box of `ratio` around its focus point (0..1 each way), at most 2560 px wide, as JPEG: the
 *  landing page's drop-to-replace crop (tools/slots.ts), so what the preview shows is what every export carries. */
async function frame(u: string, ratio: number, f: { x: number; y: number }): Promise<string> {
  const img = new Image(); img.src = u; await img.decode();
  const c0 = cropTo(img.naturalWidth, img.naturalHeight, ratio, f.x, f.y), k = Math.min(1, 2560 / c0.sw);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(c0.sw * k)); c.height = Math.max(1, Math.round(c0.sh * k));
  c.getContext('2d')!.drawImage(img, c0.sx, c0.sy, c0.sw, c0.sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}

/** Each picture cropped to fill its slot (centre crop, as the preview shows it), at twice the slot's size. */
async function croppedPictures(layout: DeckLayout, pics: Record<number, string>): Promise<Record<number, string>> {
  const out: Record<number, string> = {};
  for (const s of layout.slides) {
    const slot = s.items.find(i => i.kind === 'picture'), u = pics[s.index];
    if (!slot || !u || out[s.index]) continue;
    const img = new Image(); img.src = u; await img.decode();
    const c = document.createElement('canvas'); c.width = Math.round(slot.w * 2); c.height = Math.round(slot.h * 2);
    const k = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    c.getContext('2d')!.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
    out[s.index] = c.toDataURL('image/jpeg', 0.9);
  }
  return out;
}

/** The prompt for writing an outline with any chatbot (Sebin 12-17: his rules, matched to what the outline reader takes). */
export const aiPrompt = (topic: string, audience: string, n: number, source = '') =>
  `Write an outline for a ${n}-slide presentation about: ${topic.trim() || '[topic]'}.\nAudience: ${audience.trim() || 'general'}.\n` +
  (source.trim() ? `Source material (use only facts and numbers from here; never invent any):\n${source.trim()}\n` : 'Use only facts you are sure of; never invent numbers.\n') +
  `
Output rules. Follow them exactly.
- Output ONLY the outline as plain text. No introduction, no closing remarks, no code fences, no explanations.
- Produce exactly ${n} slides after the title. Count the "## " headings before you answer.
- Line 1 is "# " plus the deck title. Line 2 is a one-line subtitle.
- Every slide starts with "## " plus a short title (at most 6 words).
- Slide body is one of: short plain lines (each line shows as its own line); a "- " list (at most 4 items, at most 10 words each); a "1. " list for steps.
- Every slide has 1 or 2 speaker note lines, each starting with "> ". Notes are for the presenter only and carry the detail, so keep slide text light.
- Special slides, each only where it fits the story:
  - Quote: "## " then the quote in double quotes on the heading line, then a line "— Name".
  - Big number: "## 95.7%" as the heading, then one short label line.
  - Comparison: a Markdown table with a header row and 2 or 3 columns.
  - Chart: a line "chart: bar" (or "chart: line" or "chart: pie"), then a two-column Markdown table of labels and numbers. Numbers must come from the source.
  - Picture: a line "image: short description of the picture to add".
  - Section start: a line "---", then "## " plus the section name, with nothing under it.
- Structure: hook or problem, core explanation, evidence (numbers, charts), method or solution, results, limits, takeaway. The last slide is a takeaway or a closing quote.
- Vary slide types. Never use the same kind of slide more than twice in a row.
- Use plain words for the audience. Explain any jargon on the slide or in the notes.
- No bold, italics, emojis, nested lists or other Markdown.`;

export default function SlideMaker({ name }: { name: string }) {
  const [text, setText] = useState(SAMPLE);
  const [format, setFormat] = useState<'markdown' | 'text' | 'csv'>('markdown');
  const [family, setFamily] = useState<(typeof FAMILIES)[number]>('minimal');
  const [dark, setDark] = useState(false);
  const [variant, setVariant] = useState(0);
  // The brand colour: off (the look's own colour) until the user picks one; the picker waits 120 ms between redraws.
  const [colour, setColour] = useState('#2563eb');
  const [own, setOwn] = useState<string | null>(null);
  const timer = useRef(0);
  const [picks, setPicks] = useState<Record<string, SlideType>>({});
  const [pictures, setPictures] = useState<Record<number, string>>({});
  // The part of each photo shown (Sebin, 12-17: the smart picture drop): a focus point moved by drag or arrow keys,
  // and the photo cropped around it for the preview and the exports.
  const [focus, setFocus] = useState<Record<number, { x: number; y: number }>>({});
  const [framed, setFramed] = useState<Record<number, string>>({});
  const [refocus, setRefocus] = useState(0);
  const fileIn = useRef<HTMLInputElement>(null), pickFor = useRef(-1);
  // Hand-moved text, cards, tables and charts (Sebin, 12-17), by slide part and group: user input, applied after layout.
  const [moves, setMoves] = useState<Record<string, Moves>>({});
  const [msg, setMsg] = useState<MsgState>(null);
  const [ai, setAi] = useState({ open: false, topic: '', audience: '', n: 8, source: '' });
  const outline = useDeferredValue(text);
  const lookOpts = useMemo(() => ({ dark, variant, seed: family, ...(own ? brandColour(own) : {}) }), [dark, variant, family, own]);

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
    try { keys = deckKeys(text, { format, look: makeLook(family, lookOpts), types: picks }); } catch { /* laid out (and reported) below */ }
    void Promise.race([layoutCache().warm(keys), new Promise(r => setTimeout(r, 300))]).finally(() => setReady(true));
    // Only on the first visit: later edits read the memory level synchronously.
  }, []);

  // Plain text: the meaning model (blink-8M, already shipped) loads in the background once plain text is used and
  // settles what the rules leave open (plain-meaning.ts). The rules' slides show at once; these replace them when ready.
  const [meaning, setMeaning] = useState<{ text: string; hints: Hints } | null>(null);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (format !== 'text' || !ready || meaning?.text === outline) return;
    let live = true;
    const t = setTimeout(() => {
      setReading(true);
      void meaningHints(outline, async texts => (await browserCtx.run('static-embed', { op: 'embed', texts })).vectors)
        .then(h => { if (live) setMeaning({ text: outline, hints: h }); }, () => { /* the rules' slides stay */ })
        .finally(() => { if (live) setReading(false); });
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [format, ready, outline, meaning]);

  const built = useMemo(() => {
    if (!ready) return null;
    try { return buildDeck(outline, { format, look: makeLook(family, lookOpts), types: picks, cache: layoutCache(), ...(meaning?.text === outline ? { hints: meaning.hints } : {}) }); }
    catch (e) { return { error: errorText(e) } as const; }
  }, [ready, outline, format, family, lookOpts, picks, meaning]);
  // Each slide's movable groups (from the laid-out slide) and the slide as shown, with the person's offsets.
  const placed = useMemo(() => {
    if (!built || 'error' in built) return null;
    const parts = built.layout.slides.map(s => { const groups = moveGroups(s), key = slideMoveKey(s); return { key, groups, shown: applyMoves(s, moves[key], groups) }; });
    return { parts, layout: { ...built.layout, slides: parts.map(p => p.shown) } };
  }, [built, moves]);
  const anyMoved = Object.values(moves).some(m => Object.keys(m).length);

  async function load(f: File) {
    if (f.size > MAX_BYTES) { setMsg({ kind: 'err', text: 'Over 2 MB: too large for an outline.' }); return; }
    const n = f.name.toLowerCase();
    setFormat(n.endsWith('.csv') ? 'csv' : n.endsWith('.txt') ? 'text' : 'markdown');
    setText(await f.text());
    setPicks({});
  }

  function dropPicture(slideIndex: number, hasSlot: boolean, f: File | undefined) {
    if (!f) return;
    const bad = slotFileError(f);
    if (bad) { setMsg({ kind: 'err', text: bad }); return; }
    if (!hasSlot) { setMsg({ kind: 'warn', text: 'This slide has no place for a picture. Choose Image in the slide\'s type list to add one.' }); return; }
    // Kept as JPEG at most 1920 px wide, so every export can carry it (PDF and .pptx take PNG or JPEG).
    void toJpeg(f).then(u => { setFocus(p => ({ ...p, [slideIndex]: { x: 0.5, y: 0.5 } })); setPictures(p => ({ ...p, [slideIndex]: u })); }, () => setMsg({ kind: 'err', text: 'That picture could not be read.' }));
  }

  // Re-crop when a photo, its focus (after a drag or key press) or its box's shape changes.
  const ratios = built && !('error' in built) ? built.layout.slides.flatMap(s => s.items.filter(i => i.kind === 'picture').map(i => [s.index, i.w / i.h] as const)) : [];
  const ratioKey = ratios.map(r => `${r[0]}:${r[1].toFixed(3)}`).join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(ratios.filter(([i]) => pictures[i]).map(async ([i, r]) => [i, await frame(pictures[i]!, r, focus[i] ?? { x: 0.5, y: 0.5 })] as const))
      .then(xs => { if (live) setFramed(Object.fromEntries(xs)); }, () => undefined);
    return () => { live = false; };
    // focus is read when a move ends (refocus), not on every pointer move.
  }, [pictures, ratioKey, refocus]);

  const [busy, setBusy] = useState<'' | 'html' | 'pdf' | 'pptx'>('');
  async function save(kind: 'html' | 'pdf' | 'pptx') {
    if (!built || 'error' in built || busy) return;
    setBusy(kind); setMsg(null);
    try {
      const { deck } = built, layout = placed?.layout ?? built.layout, base = fileBase(deck.title), pics = await croppedPictures(layout, framed);
      // The printers and their libraries load only now, so the page itself stays small.
      const { facesUsed, fontFaceCss, toPdf, toPptxZip } = await import('./export');
      let blob: Blob, name: string;
      if (kind === 'html') {
        const css = await fontFaceCss(facesUsed(layout));
        blob = new Blob([printHtml(layout, deck.title, css, pics)], { type: 'text/html' }); name = `${base}.html`;
      } else if (kind === 'pdf') {
        blob = new Blob([await toPdf(layout, { title: deck.title, pictures: pics }) as BlobPart], { type: 'application/pdf' }); name = `${base}.pdf`;
      } else {
        blob = new Blob([await toPptxZip(layout, { title: deck.title, pictures: pics }, base) as BlobPart], { type: 'application/zip' }); name = `${base}-pptx.zip`;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  }

  const prompt = aiPrompt(ai.topic, ai.audience, ai.n, ai.source);
  return (
    <div className="page">
      <ToolHead name={name} sub="Write an outline, get a slide deck. Nothing leaves your device." badge="Preview" />
      <div className="work">
        {/* The slides come first, as on the landing page generator: preview on the left, settings in the panel. */}
        <div className="card stack ug1">
          <div className="spread">
            <span className="note m0">{built && !('error' in built) ? `${built.layout.slides.length} slides, 16:9` : ''}</span>
            <div className="row">
              <button type="button" className="btn sm p" disabled={!built || 'error' in built || !!busy} onClick={() => void save('pptx')}>{busy === 'pptx' ? 'Making…' : 'PowerPoint'}</button>
              <button type="button" className="btn sm" disabled={!built || 'error' in built || !!busy} onClick={() => void save('pdf')}>{busy === 'pdf' ? 'Making…' : 'PDF'}</button>
              <button type="button" className="btn sm" disabled={!built || 'error' in built || !!busy} onClick={() => void save('html')}>{busy === 'html' ? 'Making…' : 'HTML deck'}</button>
            </div>
          </div>
          {!built ? null : 'error' in built ? <p className="note m0" role="alert">{built.error}</p> : (
            <>
              {built.findings.length ? <p className="note m0" role="status">{built.findings.length} {built.findings.length === 1 ? 'check needs' : 'checks need'} a look: {built.findings.slice(0, 3).map(f => `slide ${f.slide}, ${f.detail}`).join('; ')}</p> : null}
              <input ref={fileIn} type="file" accept={SLOT_TYPES.join(',')} hidden aria-hidden="true" tabIndex={-1}
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (pickFor.current >= 0) dropPicture(pickFor.current, true, f); }} />
              {Object.keys(pictures).length || built.layout.slides.some(s => s.items.some(i => i.kind === 'picture')) ? <p className="note m0">Drop a photo on a picture box or click it (Enter works too). PNG, JPEG, WebP or GIF up to 4 MB, cropped to the box on this device. Drag the photo or use the arrow keys to choose the part shown.</p> : null}
              <div className="spread"><p className="note m0">Drag any text, box, table or chart to move it, or focus it and use the arrow keys. Every download keeps the new places.</p>
                {anyMoved ? <button type="button" className="btn sm" onClick={() => setMoves({})}>Put everything back</button> : null}</div>
              <ol className="slides" aria-label="Slides">
                {built.layout.slides.map((s, k) => {
                  const pos = s.type === 'title' ? -1 : built.slides.slice(0, s.index).filter(x => x.type !== 'title').length;
                  const hasSlot = s.items.some(i => i.kind === 'picture');
                  return (
                    <li key={k} className="stack" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); dropPicture(s.index, hasSlot, e.dataTransfer.files[0]); }}>
                      <SlideSvg s={placed?.parts[k]?.shown ?? s} acc={built.layout.palette.acc}
                        move={placed?.parts[k] ? { groups: placed.parts[k].groups, moves: moves[placed.parts[k].key], onMove: (g, dx, dy) => setMoves(m => {
                          const key = placed.parts[k]!.key, cur = m[key]?.[g.id] ?? { dx: 0, dy: 0 };
                          return { ...m, [key]: { ...m[key], [g.id]: clampMove(g, { dx: cur.dx + dx, dy: cur.dy + dy }) } };
                        }) } : undefined} label={`Slide ${k + 1}`} picture={framed[s.index] ?? pictures[s.index]}
                        slot={hasSlot ? {
                          hint: (() => { const n = s.items.find(i => i.kind === 'picture')?.note; return n ? `Drop a photo: ${n.length > 48 ? n.slice(0, 47) + '…' : n}` : 'Drop a photo, or click'; })(), label: `Slide ${k + 1} picture: ${pictures[s.index] ? 'drag or use the arrow keys to choose the part shown; click to replace' : 'click to choose a photo'}`,
                          onPick: () => { pickFor.current = s.index; fileIn.current?.click(); },
                          onMove: (dx, dy) => setFocus(p => { const f = p[s.index] ?? { x: 0.5, y: 0.5 }; return { ...p, [s.index]: { x: Math.min(1, Math.max(0, f.x + dx)), y: Math.min(1, Math.max(0, f.y + dy)) } }; }),
                          onMoved: () => setRefocus(n => n + 1),
                        } : undefined} />
                      {s.part[0] === 1 && s.type !== 'title' ? (
                        <label><span className="sub">Slide {k + 1} type</span> <select value={s.type} onChange={e => setPicks(p => ({ ...p, [String(pos)]: e.target.value as SlideType }))}>
                          {PICKABLE.map(t => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></label>
                      ) : <span className="sub">Slide {k + 1}</span>}
                      {s.part[0] === 1 && s.notes.length ? <p className="note m0 slnotes"><b>Speaker notes:</b> {s.notes.join(' ')}</p> : null}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
        <div className="card stack ug2">
          <div><label htmlFor="slo">Outline or any text</label>
            <textarea id="slo" className="ta320" spellCheck value={text} onChange={e => setText(e.target.value)}
              onPaste={e => {
                const t = e.clipboardData.getData('text'), el = e.currentTarget, whole = el.selectionStart === 0 && el.selectionEnd === el.value.length;
                if (/^\s{0,3}##?\s/m.test(t)) { if (format !== 'markdown') setFormat('markdown'); }
                else if (whole && format === 'markdown' && /\n\s*\n/.test(t)) setFormat('text'); // a report or notes with no # headings
              }} />
            <p className="note m0">Paste or open any text and it becomes slides: a Markdown outline (each # line starts a slide), a plain report or notes, or a CSV. Headings, lists, tables and steps are picked up on this device.{format === 'text' ? (reading ? ' Reading paragraphs by meaning…' : ' For plain text, a small on-device model (blink, about 30 MB the first time) picks each paragraph\'s key sentence and joins paragraphs on the same subject; it never chooses a layout.') : ''}</p>
            <div className="row mt6">
              <label htmlFor="slf" className="note m0">Format</label>
              <select id="slf" className="field slfmt" value={format} onChange={e => setFormat(e.target.value as typeof format)}>
                <option value="markdown">Markdown</option><option value="text">Plain text</option><option value="csv">CSV</option></select>
              {format === 'text' ? <button type="button" className="btn sm" onClick={() => { setText(plainToMarkdown(text)); setFormat('markdown'); }}>Edit as outline</button> : null}
              <label className="btn sm">Open file<input type="file" accept=".md,.markdown,.txt,.csv,text/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} /></label>
            </div></div>
          <details className="ugd" open={ai.open || undefined} onToggle={e => { const o = (e.currentTarget as HTMLDetailsElement).open; setAi(a => a.open === o ? a : { ...a, open: o }); }}>
            <summary>Write it with AI</summary>
            {/* Drawn only once opened, so the page as served links to no other site (postbuild check). */}
            {ai.open ? <div className="stack">
              <p className="note m0">Copy the prompt into ChatGPT or Claude yourself, then paste the answer into the outline. Nothing is sent from this page.</p>
              <div><label htmlFor="slat">Topic</label><input id="slat" className="field" value={ai.topic} onChange={e => setAi(a => ({ ...a, topic: e.target.value }))} /></div>
              <div><label htmlFor="slaa">Audience</label><input id="slaa" className="field" value={ai.audience} onChange={e => setAi(a => ({ ...a, audience: e.target.value }))} /></div>
              <div><label htmlFor="slan">Slides</label><input id="slan" className="field" type="number" min={3} max={30} value={ai.n} onChange={e => setAi(a => ({ ...a, n: Math.max(3, Math.min(30, Number(e.target.value) || 8)) }))} /></div>
              <div><label htmlFor="slas">Source material <span className="note inl">optional: the chatbot uses only facts from it</span></label><textarea id="slas" className="ugta" maxLength={20000} value={ai.source} onChange={e => setAi(a => ({ ...a, source: e.target.value }))} /></div>
              <div><label htmlFor="slap">Prompt</label><textarea id="slap" readOnly className="ugta ugmono ta120" value={prompt} /></div>
              <div className="row">
                <button type="button" className="btn sm" onClick={() => { void navigator.clipboard.writeText(prompt).then(() => setMsg({ kind: 'ok', text: 'Prompt copied.' })); }}>Copy prompt</button>
                <a className="btn sm" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT</a>
                <a className="btn sm" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Open Claude</a>
              </div>
            </div> : null}
          </details>
          <div className="row">
            <div className="grow"><label htmlFor="sly">Style</label><select id="sly" className="field" value={family} onChange={e => { setFamily(e.target.value as typeof family); setVariant(0); }}>
              {FAMILIES.map(f => <option key={f} value={f}>{FAMILY_NAMES[f].name}</option>)}</select></div>
          </div>
          <div><label htmlFor="slcol">Brand colour</label>
            <div className="row nowrap">
              <input type="color" id="slcol" className="ugcol" value={colour} onChange={e => {
                const v = e.target.value; setColour(v);
                clearTimeout(timer.current);
                timer.current = window.setTimeout(() => setOwn(v), 120);
              }} />
              <label className="ck m0"><input type="checkbox" checked={!own} onChange={e => setOwn(e.target.checked ? null : colour)} /> Use the style&apos;s colour</label>
            </div>
            <p className="note mt6">Your colour sets the hue; lightness is adjusted so text stays readable.</p></div>
          <div className="row">
            <label className="ck"><input type="checkbox" checked={dark} onChange={e => setDark(e.target.checked)} /> Dark version</label>
            <button type="button" className="btn" onClick={() => setVariant(v => v + 1)}>Try another look</button>
          </div>
          <p className="note m0">Slides are laid out by rules, not by a generative AI model; the same outline and look always give the same slides.</p>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
