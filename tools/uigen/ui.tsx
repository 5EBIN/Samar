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
import { embeddedFonts, familiesOf } from './fonts';
import { cssVars, exportDoc, fileBase, sectionCount, tokens, toCsv, type CsvContent, type Img, type Page } from './gen';
import { applyCsv, DEFAULTS, EMPTY, generate, isSample, nextSeed, sampleFields, uigen, type Options } from './tool';
import { TYPE_IDS, TYPE_NAMES, type TypeId } from './types';
import { IMG_SRC, toDom } from './vdom';

const DESK = 1280;
/** The user's own picture for the hero: read on the device, never sent anywhere, at most 4 MB. */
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

function mount(el: HTMLElement, p: Page, width: number | null) {
  const sh = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
  const fit = new CSSStyleSheet();
  const z = width ? Math.max(0.1, (el.clientWidth || 200) / width) : 1;
  fit.replaceSync(':host{display:block}' + (width ? `.pg{width:${width}px;zoom:${z.toFixed(4)}}` : ''));
  sh.adoptedStyleSheets = [sheetOf(p), fit];
  sh.replaceChildren(toDom(p.tree, document));
}

function Shadow({ p, width, className }: { p: Page; width: number | null; className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    mount(el, p, width);
    if (!width) return;
    const ro = new ResizeObserver(() => mount(el, p, width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [p, width]);
  return <div ref={ref} className={className} />;
}

/** Renders a page off screen at desktop width and returns it as a PNG, with the fonts embedded. */
async function toPng(p: Page): Promise<Uint8Array> {
  const host = document.createElement('div');
  host.className = 'ugoff';
  document.body.append(host);
  try {
    mount(host, p, null);
    const pg = host.shadowRoot!.querySelector<HTMLElement>('.pg')!;
    await document.fonts.ready;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const fontCss = await embeddedFonts(document, familiesOf(p.F.hd, p.F.bd));
    const r = await browserCtx.run('html-to-image', { op: 'png', node: pg, width: DESK, background: getComputedStyle(pg).backgroundColor, fontCss });
    return r.bytes;
  } finally { host.remove(); }
}

export default function LandingPageGenerator({ name }: { name: string }) {
  const [form, setForm] = useState<Options>(DEFAULTS);
  const [auto, setAuto] = useState(true);
  const [colour, setColour] = useState('#2563eb');
  const [extra, setExtra] = useState<CsvContent | undefined>();
  const [img, setImg] = useState<Img | null>(null);
  const [opts, setOpts] = useState<Options>(DEFAULTS);
  const [sel, setSel] = useState(0);
  const [view, setView] = useState<'desk' | 'phone'>('desk');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const timer = useRef(0);

  const hydrated = useHydrated();
  const gen = useMemo(() => {
    const t0 = performance.now();
    try { const g = generate(opts, extra, img); return { ...g, ms: Math.round(performance.now() - t0), err: '' }; }
    catch (e) { return { content: null, fam: null, results: [], info: '', ms: 0, err: errorText(e) }; }
  }, [opts, extra, img]);
  const r = gen.results[sel];

  const regenerate = (o: Partial<Options> = {}) => {
    const next = { ...form, colour: auto ? null : colour, ...o, pick: 0 };
    setForm(next); setOpts(next); setSel(0); setMsg(null);
  };
  const set = <K extends keyof Options>(k: K, v: Options[K]) => setForm(f => ({ ...f, [k]: v }));

  const importCsv = async (f: File | undefined) => {
    if (!f) return;
    try {
      checkInput(uigen, [{ name: f.name, type: f.type, size: f.size, bytes: new ArrayBuffer(0) }]);
      const { opts: o, extra: x } = applyCsv({ ...form, colour: auto ? null : colour }, await f.text());
      setExtra(x); setForm(o); setOpts({ ...o, pick: 0 }); setSel(0);
      toast('Content imported from ' + f.name);
    } catch (e) { setMsg({ kind: 'err', text: e instanceof Error && e.name === 'ToolError' ? e.message : 'Could not read that CSV.' }); }
  };

  const pickImage = async (f: File | undefined) => {
    if (!f) return;
    try { setImg(await readImage(f)); setSel(0); setMsg(null); toast('Image added from ' + f.name); }
    catch (e) { setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Could not read that image.' }); }
  };
  const sample = isSample(opts);
  /** A new type swaps in its own sample while the form still holds a sample (or is empty); your own words stay. */
  const pickType = (t: TypeId) => {
    const empty = !form.name && !form.tag && !form.sub && !form.features;
    if (isSample(form) || empty) { setExtra(undefined); regenerate({ ...sampleFields(t) }); } else regenerate({ type: t });
  };

  useEffect(() => { const f = takeHandFile(uigen.accepts); if (f) void importCsv(f); }, []);

  const base = fileBase(opts.name);
  const doc = async () => r && gen.content ? exportDoc(gen.content, r.page, await embeddedFonts(document, familiesOf(r.page.F.hd, r.page.F.bd))) : '';
  const png = async () => {
    if (!r) return;
    setBusy('Rendering…');
    try { saveFile(base + '-page.png', await toPng(r.page), 'image/png'); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  };

  return (
    <div className="page">
      <ToolHead name={name} sub={`Describe the product. The generator assembles up to six different pages from a library of ${sectionCount()} hand-designed sections, checks them against layout rules, ranks them and keeps the most distinct. No AI model; the same brief always gives the same pages.`} />
      <div className="work ugw">
        <div className="card stack ug2">
          <div><label htmlFor="ugty">Business type</label><select id="ugty" className="field" value={form.type} onChange={e => pickType(e.target.value as TypeId)}>{TYPE_IDS.map(t => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></div>
          {sample ? <div className="spread ugsam"><p className="note m0">Sample brief ({TYPE_NAMES[opts.type]}): {opts.name} is made up. Replace it with your own.</p><button className="btn sm" onClick={() => { const e = { ...EMPTY, type: form.type, goal: form.goal }; setExtra(undefined); setForm(e); setOpts(e); setSel(0); setMsg(null); }}>Clear sample</button></div> : null}
          <div><label htmlFor="ugn">Product name</label><input id="ugn" className="field" maxLength={300} value={form.name} onChange={e => set('name', e.target.value)} /></div>
          <div><label htmlFor="ugt">Headline</label><input id="ugt" className="field" maxLength={300} value={form.tag} onChange={e => set('tag', e.target.value)} /></div>
          <div><label htmlFor="ugs">One-line description</label><textarea id="ugs" className="ugta" maxLength={1000} value={form.sub} onChange={e => set('sub', e.target.value)} /></div>
          <div><label htmlFor="ugf">Features <span className="note inl">one per line, Title: description</span></label><textarea id="ugf" className="ugtb" maxLength={4000} value={form.features} onChange={e => set('features', e.target.value)} /></div>
          <div className="row">
            <div className="grow"><label htmlFor="ugg">Goal</label><select id="ugg" className="field" value={form.goal} onChange={e => regenerate({ goal: e.target.value as Options['goal'] })}><option value="sell">Sign-ups</option><option value="lead">Leads, no pricing</option></select></div>
            <div className="grow"><label htmlFor="ugb">Button text <span className="note inl">optional</span></label><input id="ugb" className="field" maxLength={40} placeholder={form.goal === 'sell' ? 'Start free' : 'Contact us'} value={form.button} onChange={e => set('button', e.target.value)} /></div>
          </div>
          <div><label htmlFor="ugi">Hero image <span className="note inl">optional, stays on this device</span></label>
            <div className="row">
              <button id="ugi" className="btn sm" onClick={() => imgRef.current?.click()}>{img ? 'Change image' : 'Add image'}</button>
              {img ? <><span className="note m0">{img.w} × {img.h} px</span><button className="btn sm" onClick={() => setImg(null)}>Remove image</button></> : <span className="note m0">Without one, pages show a box marked Add your image.</span>}
              <input ref={imgRef} type="file" accept={IMG_TYPES.join(',')} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void pickImage(f); }} />
            </div></div>
          <div className="row">
            <div className="grow"><label htmlFor="ugy">Style</label><select id="ugy" className="field" value={form.style} onChange={e => regenerate({ style: e.target.value as Options['style'] })}><option value="auto">Match the brief</option><option value="clean">Clean</option><option value="editorial">Editorial</option><option value="bold">Bold</option></select></div>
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
            <button className="btn" onClick={() => regenerate({ seed: nextSeed(opts.seed) })}>More options</button>
            <button className="btn p" onClick={() => regenerate()}>Generate</button>
          </div>
          <p className="note">{gen.info}{gen.info && hydrated ? ` · ${gen.ms} ms` : ''}</p>
          <p className="note">Pages hold only what you give: stats, customer quotes, logos, plans and questions appear once you add them to the content CSV (Export CSV, fill it in, Import CSV).</p>
          <Msg m={msg ?? (gen.err ? { kind: 'err', text: gen.err } : null)} />
        </div>
        <div className="card ug1">
          <div className="ugth">{gen.results.map((x, i) => (
            <button key={i} className={i === sel ? 'ugt on' : 'ugt'} aria-label={`Option ${i + 1}`} aria-pressed={i === sel} onClick={() => setSel(i)}>
              <Shadow p={x.page} width={DESK} className="ugs" /><span>Option {i + 1} · {x.cand.secs.length} sections</span>
            </button>))}</div>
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
          {r ? <Shadow p={r.page} width={view === 'desk' ? DESK : null} className={view === 'desk' ? 'ugpv' : 'ugpv phone'} /> : null}
        </div>
      </div>
    </div>
  );
}
