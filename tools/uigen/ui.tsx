'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { useHydrated } from '@/core/hydrated';
import { browserCtx, errorText } from '@/core/run';
import { copyText, saveFile, toast } from '@/core/save';
import { checkInput } from '../types';
import { embeddedFonts, familiesOf } from '@/engines/sitegen/fonts';
import { BUTTONS, cssVars, exportDoc, features, fileBase, sectionCount, tokens, toCsv, type CsvContent, type Img, type Page } from '@/engines/sitegen/gen';
import { applyCsv, DEFAULTS, EMPTY, generate, isSample, nextSeed, sampleFields, seenWith, uigen, type Generated, type Media, type Options } from './tool';
import { fpText } from '@/engines/sitegen/compose';
import { TONES } from '@/engines/sitegen/brief';
import { aiPrompt, applyAi, MAX_ANSWER } from './ai';
import { iconHints } from '@/engines/sitegen/icons';
import { matchBrief, type Match } from '@/engines/sitegen/match';
import { FAMILIES, FAMILY_IDS, MACRO_IDS, MACRO_NAMES, RECIPES, type FamilyKey } from '@/engines/sitegen/recipes';
import { TYPE_IDS, TYPE_NAMES, type TypeId } from '@/engines/sitegen/types';
import { STILL } from '@/engines/sitegen/motion';
import { IMG_SRC, toDom } from '@/engines/sitegen/vdom';
import { stripSlots, swapPictures, type SlotPic } from '@/engines/sitegen/slots';
import { armSlots, readSlotPicture, SLOT_CSS, slotFileError, slotName, SLOT_TYPES, type SlotHooks } from '../slots';

const DESK = 1280;
const MODEL_MB = 31;
/** The user's own pictures (photos and logo): read on the device, never sent anywhere, at most 4 MB each. The first
 * photo leads the page; up to 7 more fill the photo section. */
export const MAX_PHOTOS = 8;
export const IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_IMG = 4 * 1024 * 1024;
async function readImage(f: File): Promise<Img> {
  if (!IMG_TYPES.includes(f.type)) throw new Error('Use a PNG, JPEG, WebP or GIF image.');
  if (f.size > MAX_IMG) throw new Error('That image is over 4 MB. Use a smaller one.');
  const src = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); });
  if (!IMG_SRC.test(src)) throw new Error('Could not read that image.');
  const bm = await createImageBitmap(f);
  try { return { src, w: bm.width, h: bm.height, alt: '' }; } finally { bm.close(); }
}
// One constructed style sheet per page, shared by its thumbnail and the big preview. Adopted into a shadow root,
// so the preview needs no <style> element, no style attribute and no HTML parsing.
const sheets = new WeakMap<Page, CSSStyleSheet>();
const sheetOf = (p: Page) => { let s = sheets.get(p); if (!s) { s = new CSSStyleSheet(); s.replaceSync(p.css); sheets.set(p, s); } return s; };

/** `still` turns the motion layer off: thumbnails and the PNG capture show the finished page, never a frame mid-fade. */
function mount(el: HTMLElement, p: Page, width: number | null, still = false, rebuild = true, slots = false) {
  const sh = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
  const fit = new CSSStyleSheet();
  const z = width ? Math.max(0.1, (el.clientWidth || 200) / width) : 1;
  fit.replaceSync(':host{display:block}' + (width ? `.pg{width:${width}px;zoom:${z.toFixed(4)}}` : '') + (still ? STILL : '') + (slots ? SLOT_CSS : ''));
  sh.adoptedStyleSheets = [sheetOf(p), fit];
  // A resize only refits; rebuilding would replay the entrance on every resize.
  if (rebuild || !sh.firstChild) sh.replaceChildren(toDom(p.tree, document));
}

/** `slots`: the big preview's picture boxes take a dropped or chosen photo (round 12 part 4, tools/slots.ts). */
function Shadow({ p, width, className, still = false, slots, owned }: { p: Page; width: number | null; className: string; still?: boolean; slots?: SlotHooks; owned?: ReadonlySet<string> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    mount(el, p, width, still, true, !!slots);
    const disarm = slots ? armSlots(el.shadowRoot!, slots, owned) : null;
    const ro = width ? new ResizeObserver(() => mount(el, p, width, still, false, !!slots)) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); disarm?.(); };
  }, [p, width, still, slots, owned]);
  return still ? <div ref={ref} className={className} inert aria-hidden="true" /> : <div ref={ref} className={className} />;
}

/** Renders a page off screen at desktop width and returns it as a PNG, with the fonts embedded. */
async function toPng(p: Page): Promise<Uint8Array> {
  const host = document.createElement('div');
  host.className = 'ugoff';
  document.body.append(host);
  try {
    mount(host, { ...p, tree: stripSlots(p.tree) as Page['tree'] }, null, true);
    const pg = host.shadowRoot!.querySelector<HTMLElement>('.pg')!;
    await document.fonts.ready;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const fontCss = await embeddedFonts(document, familiesOf(p.F.hd, p.F.bd, p.F.ui ?? ''));
    const r = await browserCtx.run('html-to-image', { op: 'png', node: pg, width: DESK, background: getComputedStyle(pg).backgroundColor, fontCss });
    return r.bytes;
  } finally { host.remove(); }
}

export default function LandingPageGenerator({ name }: { name: string }) {
  const [form, setForm] = useState<Options>(DEFAULTS);
  const [auto, setAuto] = useState(true);
  const [colour, setColour] = useState('#2563eb');
  const [extra, setExtra] = useState<CsvContent | undefined>();
  const [photos, setPhotos] = useState<Img[]>([]);
  const [logo, setLogo] = useState<Img | null>(null);
  const media: Media = useMemo(() => ({ photos, logo }), [photos, logo]);
  const [opts, setOpts] = useState<Options>(DEFAULTS);
  const [sel, setSel] = useState(0);
  const [view, setView] = useState<'desk' | 'phone'>('desk');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const [desc, setDesc] = useState('');
  const [aiText, setAiText] = useState('');
  const [match, setMatch] = useState<Match | null>(null);
  /** blink-8M's icon picks for features no keyword fits; worked out only once the model is loaded for the brief match,
   * so icons never download it by themselves (icons.ts). */
  const [hints, setHints] = useState<Record<string, string | null>>({});
  const [blink, setBlink] = useState(false);
  const embed = async (texts: string[]) => (await browserCtx.run('static-embed', { op: 'embed', texts })).vectors;
  useEffect(() => {
    if (!blink) return;
    let live = true;
    void iconHints(features(opts.features), opts.type, embed).then(h => { if (live) setHints(h); }).catch(() => {});
    return () => { live = false; };
  }, [blink, opts.features, opts.type]);

  const hydrated = useHydrated();
  /** Fingerprints shown since the brief last changed: More options never brings one back. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const gen = useMemo(() => {
    const t0 = performance.now();
    // Generated with the picture boxes marked (preview only): the marks change no design, and exports drop them.
    try { const g = generate(opts, extra, media, seen, hints, true); return { ...g, ms: Math.round(performance.now() - t0), err: '' }; }
    catch (e) { return { content: null, fam: null, results: [], info: '', ms: 0, err: errorText(e) }; }
  }, [opts, extra, media, seen, hints]);
  const r = gen.results[sel];
  // ---- Drop-to-replace (round 12 part 4): a photo dropped on the main picture or a gallery photo replaces it in this
  // option only, cropped to the box; the option keeps its fingerprint and layout. Same code as the Website maker.
  const [over, setOver] = useState<Record<string, Record<string, SlotPic>>>({});
  const optKey = r ? fpText(r.fp, r.order) : '';
  const mine = useMemo(() => over[optKey] ?? {}, [over, optKey]);
  const page = useMemo(() => (r ? { ...r.page, tree: swapPictures(r.page.tree, mine, gen.content?.name ?? '') } : null), [r, mine, gen.content]);
  const slotFor = useRef<{ slot: string; ratio: number } | null>(null), slotImg = useRef<HTMLInputElement>(null);
  const srcs = useRef(new Map<string, { f: Blob; x: number; y: number }>());
  const place = async (slot: string, f: Blob, ratio: number, x = 0.5, y = 0.5) => {
    const img = await readSlotPicture(f, slot, ratio, { x, y });
    srcs.current.set(`${optKey}|${slot}`, { f, x, y });
    setOver(o => ({ ...o, [optKey]: { ...(o[optKey] ?? {}), [slot]: { src: img.src, w: img.w, h: img.h } } }));
  };
  const putSlot = async (slot: string, f: File, ratio: number) => {
    const bad = slotFileError(f);
    if (bad) { setMsg({ kind: 'err', text: bad }); return; }
    if (!optKey || !/^(?:hero|gallery-\d{1,2})$/.test(slot)) return;
    try { await place(slot, f, ratio); setMsg(null); toast(`${slotName(slot)[0]!.toUpperCase()}${slotName(slot).slice(1)} changed in this option`); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  const nudgeSlot = async (slot: string, dx: number, dy: number, ratio: number) => {
    const s = srcs.current.get(`${optKey}|${slot}`);
    if (!s) return;
    const cl = (v: number) => Math.min(1, Math.max(0, v));
    try { await place(slot, s.f, ratio, cl(s.x + dx), cl(s.y + dy)); } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  const putRef = useRef(putSlot), nudgeRef = useRef(nudgeSlot);
  putRef.current = putSlot; nudgeRef.current = nudgeSlot;
  const slotHooks = useMemo<SlotHooks>(() => ({
    drop: (slot, f, ratio) => void putRef.current(slot, f, ratio),
    pick: (slot, ratio) => { slotFor.current = { slot, ratio }; slotImg.current?.click(); },
    nudge: (slot, dx, dy, ratio) => void nudgeRef.current(slot, dx, dy, ratio),
  }), []);
  const owned = useMemo(() => new Set(Object.keys(mine)), [mine]);
  const unSlot = (slot: string) => { srcs.current.delete(`${optKey}|${slot}`); setOver(o => { const m = { ...(o[optKey] ?? {}) }; delete m[slot]; return { ...o, [optKey]: m }; }); };
  const slotUndo = (slot: string) => (slot === 'hero' ? (photos.length ? 'Use your first photo again' : 'Use artwork again') : `Use ${slotName(slot)} again`);

  const regenerate = (o: Partial<Options> = {}, more = false) => {
    const next = { ...form, colour: auto ? null : colour, ...o, pick: 0 };
    setSeen(more && gen.content ? seenWith(seen, gen as Generated) : new Set());
    setForm(next); setOpts(next); setSel(0); setMsg(null);
  };
  /** The first edit of a sample's name, headline, offer or features starts the user's own brief: the sample's
   * made-up hours, menu, area, audience and languages go with it, so they never land on the user's page. */
  const set = <K extends keyof Options>(k: K, v: Options[K]) => setForm(f => {
    const own = isSample(f) && ['name', 'tag', 'sub', 'features'].includes(k);
    return { ...f, ...(own ? { area: '', hours: '', items: '', audience: '', langs: '' } : {}), [k]: v };
  });

  /** A chatbot's answer, pasted by the user: words are used, facts stay the user's own (tools/uigen/ai.ts). */
  const useAnswer = () => {
    try {
      const { opts: o, extra: x, note } = applyAi({ ...form, colour: auto ? null : colour }, extra, aiText);
      setExtra(x); setForm(o); setOpts({ ...o, pick: 0 }); setSel(0); setAiText('');
      setMsg({ kind: 'ok', text: note });
    } catch (e) { setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Could not read that answer.' }); }
  };

  const importCsv = async (f: File | undefined) => {
    if (!f) return;
    try {
      checkInput(uigen, [{ name: f.name, type: f.type, size: f.size, bytes: new ArrayBuffer(0) }]);
      const { opts: o, extra: x } = applyCsv({ ...form, colour: auto ? null : colour }, await f.text());
      setExtra(x); setForm(o); setOpts({ ...o, pick: 0 }); setSel(0);
      toast('Content imported from ' + f.name);
    } catch (e) { setMsg({ kind: 'err', text: e instanceof Error && e.name === 'ToolError' ? e.message : 'Could not read that CSV.' }); }
  };

  const pickPhotos = async (fs: File[]) => {
    if (!fs.length) return;
    try {
      const room = MAX_PHOTOS - photos.length;
      if (room <= 0) throw new Error(`Up to ${MAX_PHOTOS} photos. Remove one to add another.`);
      const add: Img[] = [];
      for (const f of fs.slice(0, room)) add.push(await readImage(f));
      setPhotos(p => [...p, ...add].slice(0, MAX_PHOTOS)); setSel(0); setMsg(null);
      toast(fs.length > room ? `Added ${add.length} of ${fs.length} photos (up to ${MAX_PHOTOS}).` : add.length === 1 ? 'Photo added from ' + fs[0]!.name : `${add.length} photos added`);
    } catch (e) { setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Could not read that image.' }); }
  };
  const pickLogo = async (f: File | undefined) => {
    if (!f) return;
    try { setLogo(await readImage(f)); setSel(0); setMsg(null); toast('Logo added from ' + f.name); }
    catch (e) { setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Could not read that image.' }); }
  };
  const sample = isSample(opts);
  /** A new type swaps in its own sample while the form still holds a sample (or is empty); your own words stay. */
  const typePatch = (t: TypeId): Partial<Options> => {
    const empty = !form.name && !form.tag && !form.sub && !form.features && !form.area && !form.hours && !form.items && !form.audience && !form.langs;
    if (isSample(form) || empty) { setExtra(undefined); return { ...sampleFields(t) }; }
    return { type: t };
  };
  const pickType = (t: TypeId) => regenerate(typePatch(t));

  useEffect(() => { const f = takeHandFile(uigen.accepts); if (f) void importCsv(f); }, []);

  /** blink-8M matches the description to a type and a family; nothing else uses it (patent watch). When the nearest
   * anchor is below 0.35, the user picks instead. */
  const suggest = async () => {
    if (!desc.trim()) return;
    setBusy(`Loading the matching model (about ${MODEL_MB} MB, once)…`);
    try {
      const m = await matchBrief(desc, embed);
      setMatch(m); setMsg(null); setBlink(true);
      // One update for both: two in a row would build the second from the form before the first.
      const patch: Partial<Options> = { ...(m.typeSure && m.type[0]!.id !== form.type ? typePatch(m.type[0]!.id) : {}), ...(m.familySure ? { style: m.family[0]!.id } : {}) };
      if (Object.keys(patch).length) regenerate(patch);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  };
  const famChoices: FamilyKey[] = match?.familySure ? [] : RECIPES[form.type].fams;

  const base = fileBase(opts.name);
  const doc = async () => page && gen.content ? exportDoc(gen.content, page, await embeddedFonts(document, familiesOf(page.F.hd, page.F.bd, page.F.ui ?? ''))) : '';
  const png = async () => {
    if (!r) return;
    setBusy('Rendering…');
    try { saveFile(base + '-page.png', await toPng(page ?? r.page), 'image/png'); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  };

  return (
    <div className="page">
      <ToolHead name={name} sub={`Describe the product. The generator assembles up to six different pages from a library of ${sectionCount()} hand-designed sections, checks them against layout rules, ranks them and keeps the most distinct. Pages are built by rules, not by a generative AI model, and the same brief always gives the same pages. The optional “Suggest type and style” uses a small model on your device only to match your description to a business type and style.`} />
      <div className="work ugw">
        {/* The preview comes first in the page as well as on screen (.ug1 order 1): while a slow connection is still
            delivering the page, the browser may draw what it has, and a form drawn alone in the left column would then
            jump right when the preview arrives (desktop CLS 0.23 in the vitals gate, 2026-12-15). */}
        <div className="card ug1">
          <div className="ugth">{gen.results.map((x, i) => (
            <div key={i} className="ugtw">
              <button className={i === sel ? 'ugt on' : 'ugt'} aria-pressed={i === sel} onClick={() => setSel(i)}>
                <Shadow p={x.page} width={DESK} className="ugs" still /><span>Option {i + 1}</span>
              </button>
              <small className="ugfp">{x.cand.secs.length} sections · {fpText(x.fp, x.order)}</small>
            </div>))}</div>
          <div className="spread ugbar">
            <Seg label="Preview width" value={view} onChange={setView} options={[['desk', 'Desktop'], ['phone', 'Phone']]} />
            <div className="row">
              <button className="btn sm" disabled={!r} onClick={async () => void copyText(await doc())}>Copy HTML</button>
              <button className="btn sm p" disabled={!r} onClick={async () => saveFile(base + '-page.html', new TextEncoder().encode(await doc()), 'text/html')}>Export HTML</button>
            </div>
          </div>
          <div className="row ugbar2">
            <span className="note m0">Design</span>
            <button className="btn sm" disabled={!r} onClick={() => r && saveFile(base + '-tokens.json', new TextEncoder().encode(JSON.stringify(tokens(r.page), null, 2)), 'application/json')}>Tokens JSON</button>
            <button className="btn sm" disabled={!r} onClick={() => r && saveFile(base + '-theme.css', new TextEncoder().encode(cssVars(r.page)), 'text/css')}>CSS variables</button>
            <button className="btn sm" disabled={!r || !!busy} onClick={() => void png()}>{busy || 'PNG'}</button>
            <span className="note m0 ml10">Content</span>
            <button className="btn sm" disabled={!gen.content} onClick={() => gen.content && saveFile(base + '-content.csv', new TextEncoder().encode('﻿' + toCsv(gen.content)), 'text/csv')}>Export CSV</button>
            <button className="btn sm" onClick={() => fileRef.current?.click()}>Import CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void importCsv(f); }} />
          </div>
          {r ? <p className="note m0">Drop a photo on the main picture or a gallery photo, or click it (Tab and Enter work too). PNG, JPEG, WebP or GIF up to 4 MB, cropped to the box on this device; it changes this option only. Drag your photo or use the arrow keys to choose the part shown.</p> : null}
          {owned.size ? <div className="row">{[...owned].sort().map(k => <button key={k} className="btn sm" onClick={() => unSlot(k)}>{slotUndo(k)}</button>)}</div> : null}
          {page ? <Shadow p={page} width={view === 'desk' ? DESK : null} className={view === 'desk' ? 'ugpv' : 'ugpv phone'} slots={slotHooks} owned={owned} /> : null}
          <input ref={slotImg} type="file" accept={SLOT_TYPES.join(',')} hidden onChange={e => { const f = e.target.files?.[0], t = slotFor.current; e.target.value = ''; if (f && t) void putSlot(t.slot, f, t.ratio); }} />
        </div>
        <div className="card stack ug2">
          <div><label htmlFor="ugds">Describe your business <span className="note inl">optional: suggests the type and style</span></label>
            <textarea id="ugds" className="ugta" maxLength={4000} placeholder="A small coffee place by the beach with cakes and karak" value={desc} onChange={e => { setDesc(e.target.value); setMatch(null); }} />
            <div className="row mt6"><button className="btn sm" disabled={!desc.trim() || !!busy} onClick={() => void suggest()}>{busy.startsWith('Loading the matching') ? busy : 'Suggest type and style'}</button></div>
            {match ? <div className="ugmt" role="status">
              {match.typeSure ? <p className="note m0">Type: {TYPE_NAMES[match.type[0]!.id]} (match {match.type[0]!.score.toFixed(2)}).</p>
                : <div className="row"><span className="note m0">Which type fits best?</span>{match.type.slice(0, 3).map(t => <button key={t.id} className="btn sm" onClick={() => { pickType(t.id); setMatch({ ...match, typeSure: true, type: [t, ...match.type.filter(x => x !== t)] }); }}>{TYPE_NAMES[t.id]}</button>)}</div>}
              {match.familySure ? <p className="note m0">Style: {FAMILIES[match.family[0]!.id].name} (match {match.family[0]!.score.toFixed(2)}).</p>
                : <div className="row"><span className="note m0">Which style? Suggested for {TYPE_NAMES[form.type].toLowerCase()}:</span>{famChoices.map(f => <button key={f} className="btn sm" onClick={() => { regenerate({ style: f }); setMatch({ ...match, familySure: true, family: [{ id: f, score: 1 }, ...match.family.filter(x => x.id !== f)] }); }}>{FAMILIES[f].name}</button>)}</div>}
            </div> : null}</div>
          <div><label htmlFor="ugty">Business type</label><select id="ugty" className="field" value={form.type} onChange={e => pickType(e.target.value as TypeId)}>{TYPE_IDS.map(t => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></div>
          {sample ? <div className="spread ugsam"><p className="note m0">Sample brief ({TYPE_NAMES[opts.type]}): {opts.name} is made up. Replace it with your own.</p><button className="btn sm" onClick={() => { const e = { ...EMPTY, type: form.type, goal: form.goal }; setExtra(undefined); setForm(e); setOpts(e); setSel(0); setMsg(null); }}>Clear sample</button></div> : null}
          <div className="note m0">Every field is optional. A field you leave empty adds nothing to the page.</div>
          <div><label htmlFor="ugn">Business name</label><input id="ugn" className="field" maxLength={300} value={form.name} onChange={e => set('name', e.target.value)} /></div>
          <div><label htmlFor="ugt">Headline</label><input id="ugt" className="field" maxLength={300} value={form.tag} onChange={e => set('tag', e.target.value)} /></div>
          <div><label htmlFor="ugs">One-line offer</label><textarea id="ugs" className="ugta" maxLength={1000} value={form.sub} onChange={e => set('sub', e.target.value)} /></div>
          <div><label htmlFor="ugf">Features <span className="note inl">one per line, Title: description</span></label><textarea id="ugf" className="ugtb" maxLength={4000} value={form.features} onChange={e => set('features', e.target.value)} /></div>
          <div className="row">
            <div className="grow"><label htmlFor="ugg">Goal</label><select id="ugg" className="field" value={form.goal} onChange={e => regenerate({ goal: e.target.value as Options['goal'] })}><option value="sell">Sign-ups</option><option value="lead">Leads, no pricing</option><option value="visit">Visits to your place</option><option value="book">Bookings</option></select></div>
            <div className="grow"><label htmlFor="ugb">Button text <span className="note inl">your call to action</span></label><input id="ugb" className="field" maxLength={40} placeholder={BUTTONS[form.goal][0]} value={form.button} onChange={e => set('button', e.target.value)} /></div>
          </div>
          <details className="ugd" open={!!(form.area || form.hours || form.phone || form.email || form.address || form.langs) || undefined}>
            <summary>Place and contact</summary>
            <div className="stack">
              <div><label htmlFor="uga">Area or location</label><input id="uga" className="field" maxLength={300} placeholder="Old Town" value={form.area} onChange={e => set('area', e.target.value)} /></div>
              <div><label htmlFor="ugh">Opening hours <span className="note inl">one per line, Days: times</span></label><textarea id="ugh" className="ugta" maxLength={2000} placeholder="Mon–Fri: 8 am – 6 pm" value={form.hours} onChange={e => set('hours', e.target.value)} /></div>
              <div className="row">
                <div className="grow"><label htmlFor="ugp">Phone</label><input id="ugp" className="field" type="tel" maxLength={60} value={form.phone} onChange={e => set('phone', e.target.value)} /></div>
                <div className="grow"><label htmlFor="uge">Email</label><input id="uge" className="field" type="email" maxLength={200} value={form.email} onChange={e => set('email', e.target.value)} /></div>
              </div>
              <div><label htmlFor="ugad">Address</label><textarea id="ugad" className="ugta" maxLength={400} value={form.address} onChange={e => set('address', e.target.value)} /></div>
              <div><label htmlFor="ugl">Languages you speak</label><input id="ugl" className="field" maxLength={300} placeholder="English, Arabic" value={form.langs} onChange={e => set('langs', e.target.value)} /></div>
            </div>
          </details>
          <details className="ugd" open={!!form.items || undefined}>
            <summary>Services or menu with prices</summary>
            <div><label htmlFor="ugit">Items <span className="note inl">one per line, Name | price | note</span></label><textarea id="ugit" className="ugtb" maxLength={6000} placeholder="Flat white | 14" value={form.items} onChange={e => set('items', e.target.value)} /></div>
          </details>
          <details className="ugd" open={!!form.audience || form.tone !== 'auto' || undefined}>
            <summary>Audience and tone</summary>
            <div className="stack">
              <div><label htmlFor="ugau">Who it's for</label><input id="ugau" className="field" maxLength={600} value={form.audience} onChange={e => set('audience', e.target.value)} /></div>
              <div><label htmlFor="ugto">Tone</label><select id="ugto" className="field" value={form.tone} onChange={e => regenerate({ tone: e.target.value as Options['tone'] })}>{TONES.map(t => <option key={t} value={t}>{t === 'auto' ? 'Match the brief' : t[0]!.toUpperCase() + t.slice(1)}</option>)}</select></div>
            </div>
          </details>
          <details className="ugd" open={!!form.social || undefined}>
            <summary>Social links</summary>
            <div><label htmlFor="ugso">Links <span className="note inl">one https address per line</span></label><textarea id="ugso" className="ugta" maxLength={3000} placeholder="https://instagram.com/yourname" value={form.social} onChange={e => set('social', e.target.value)} /></div>
          </details>
          <details className="ugd">
            <summary>Write it with AI</summary>
            <p className="note m0">Copy this prompt into any chatbot, then paste its answer below. Nothing is sent from this page. The answer can write your headline, features, questions and notes; prices, hours, contact details, links and customer quotes stay yours.</p>
            <div><label htmlFor="ugai">Prompt <span className="note inl">built from your brief</span></label><textarea id="ugai" className="ugta ugmono" readOnly rows={8} value={aiPrompt(form)} /></div>
            <div className="row mt6"><button className="btn sm" onClick={() => void copyText(aiPrompt(form))}>Copy prompt</button></div>
            <div><label htmlFor="ugaa">The chatbot's answer <span className="note inl">the CSV it wrote; you can also save it as a file and use Import CSV</span></label><textarea id="ugaa" className="ugta ugmono" rows={6} maxLength={MAX_ANSWER} placeholder={'section,field,text\nhero,headline,…'} value={aiText} onChange={e => setAiText(e.target.value)} /></div>
            <div className="row mt6"><button className="btn sm" disabled={!aiText.trim()} onClick={useAnswer}>Use the answer</button></div>
          </details>
          <div><label htmlFor="ugi">Photos <span className="note inl">stay on this device; the first leads the page</span></label>
            <div className="row">
              <button id="ugi" className="btn sm" disabled={photos.length >= MAX_PHOTOS} onClick={() => imgRef.current?.click()}>Add photos</button>
              {photos.length ? <button className="btn sm" onClick={() => setPhotos([])}>Remove all photos</button> : <span className="note m0">Without one, pages use artwork drawn from your colours.</span>}
              <input ref={imgRef} id="ugif" type="file" multiple accept={IMG_TYPES.join(',')} hidden onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void pickPhotos(f); }} />
            </div>
            {photos.length ? <ul className="ugph">{photos.map((p, i) => <li key={i}><span className="note m0">{i + 1}. {p.w} × {p.h} px{i === 0 ? ' (hero)' : ''}</span><button className="btn sm" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(ps => ps.filter((_, j) => j !== i))}>Remove</button></li>)}</ul> : null}</div>
          <div><label htmlFor="uglo">Logo <span className="note inl">stays on this device</span></label>
            <div className="row">
              <button id="uglo" className="btn sm" onClick={() => logoRef.current?.click()}>{logo ? 'Change logo' : 'Add logo'}</button>
              {logo ? <><span className="note m0">{logo.w} × {logo.h} px</span><button className="btn sm" onClick={() => setLogo(null)}>Remove logo</button></> : null}
              <input ref={logoRef} id="uglf" type="file" accept={IMG_TYPES.join(',')} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void pickLogo(f); }} />
            </div></div>
          <div className="row">
            <div className="grow"><label htmlFor="ugy">Style</label><select id="ugy" className="field" value={form.style} onChange={e => regenerate({ style: e.target.value as Options['style'] })}><option value="auto">Match the business</option>{FAMILY_IDS.map(f => <option key={f} value={f}>{FAMILIES[f].name}</option>)}</select></div>
            <div className="grow"><label htmlFor="ugsh">Shape</label><select id="ugsh" className="field" value={form.shape} onChange={e => regenerate({ shape: e.target.value as Options['shape'] })}><option value="auto">Match the business</option>{MACRO_IDS.map(m => <option key={m} value={m}>{MACRO_NAMES[m]}</option>)}</select></div>
          </div>
          <div><label htmlFor="ugcol">Brand colour</label>
            <div className="row nowrap">
              <input type="color" id="ugcol" className="ugcol" value={colour} onChange={e => {
                const v = e.target.value; setColour(v); setAuto(false);
                clearTimeout(timer.current);
                timer.current = window.setTimeout(() => regenerate({ colour: v }), 120);
              }} />
              <label className="ck m0"><input type="checkbox" checked={auto} onChange={e => { setAuto(e.target.checked); regenerate({ colour: e.target.checked ? null : colour }); }} /> Pick from the brief</label>
            </div>
            <p className="note mt6">Your colour sets the hue; lightness is adjusted so text stays readable.</p></div>
          <div className="row">
            <label className="ck"><input type="checkbox" checked={form.dark} onChange={e => regenerate({ dark: e.target.checked })} /> Dark version</label>
            <button className="btn" onClick={() => regenerate({ seed: nextSeed(opts.seed) }, true)}>More options</button>
            <button className="btn p" onClick={() => regenerate()}>Generate</button>
          </div>
          <p className="note">{gen.info}{gen.info && hydrated ? ` · ${gen.ms} ms` : ''}</p>
          <p className="note">Pages hold only what you give: stats, customer quotes, customer logos, plans and questions appear once you add them to the content CSV (Export CSV, fill it in, Import CSV).</p>
          <Msg m={msg ?? (gen.err ? { kind: 'err', text: gen.err } : null)} />
        </div>
      </div>
    </div>
  );
}
