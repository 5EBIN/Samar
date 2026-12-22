'use client';
// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text: here blink-8M (with the softmax heads) suggests where an extra block of the user's
// own text goes, and every suggestion is shown in its dropdowns before anything is placed.
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { useHydrated } from '@/core/hydrated';
import { browserCtx, errorText } from '@/core/run';
import { saveFile, toast } from '@/core/save';
import { embeddedFonts, familiesOf } from '@/engines/sitegen/fonts';
import { content, cssVars, fileBase, toCsv, tokens, type Img, type Page } from '@/engines/sitegen/gen';
import { DEFAULTS, EMPTY, nextSeed, sampleFields, seenWith, type Generated, type Options } from '@/engines/sitegen/landing';
import { OPTION_SLOT, packSite, productsCsv, readContentCsv, readProductsCsv, tailwindTheme, withPictures, type SlotPic } from '@/engines/sitegen/pack';
import { pageChoices, placeBlocks, type Heads, type Placed } from '@/engines/sitegen/place';
import { PAGE_SETS, pageName, TEXT_TYPES, type PageKind, type TextType } from '@/engines/sitegen/route';
import { MAX_ITEMS, type ProductIn, type SiteIn } from '@/engines/sitegen/site';
import { fpText } from '@/engines/sitegen/compose';
import { FAMILIES, FAMILY_IDS } from '@/engines/sitegen/recipes';
import { TYPE_IDS, TYPE_NAMES, type TypeId } from '@/engines/sitegen/types';
import { STILL } from '@/engines/sitegen/motion';
import { PAGE_HREF, toDom } from '@/engines/sitegen/vdom';
import { build, designs } from './tool';
import { IMG_TYPES, readPicture } from './images';
import { CAFE_BRIEF, CAFE_EXTRAS, CAFE_HOME, CAFE_PRODUCTS, SAMPLE_PHOTO_NOTE, SAMPLE_SRCS, type SamplePic } from './cafe-sample';
import { armSlots, readSlotPicture, SLOT_CSS, slotFileError, slotName, SLOT_TYPES, type SlotHooks } from '../slots';

const DESK = 1280;
const MODEL_MB = 31;
const MAX_PHOTOS = 8;
const MAX_EXTRAS = 12;
const TYPE_LABEL: Record<TextType, string> = {
  steps: 'Steps (how it works)', reasons: 'Reasons people come', audience: "Who it's for", story: 'Story', team: 'Team',
  visit: 'Getting here', policy: 'Rules and policies', offer: 'Offer', faq: 'Question and answer',
};
type Extra = { id: number; head: string; text: string; type: TextType | null; page: PageKind | null; by: Placed['typeBy'] | 'you'; pageBy: Placed['pageBy'] | 'you' };
type Row = ProductIn & { key: number };

// ---- The café sample is the Website maker's own (Samar, cafe-sample.ts); other types use the shared samples.
const sampleOf = (t: TypeId) => (t === 'cafe' ? { ...sampleFields(t), ...CAFE_BRIEF } : sampleFields(t));
const MAKER_DEFAULTS: Options = { ...DEFAULTS, ...CAFE_BRIEF };
const SAMPLE_KEYS = ['name', 'tag', 'sub', 'features', 'area', 'hours', 'items', 'audience', 'langs'] as const;
const CONTACT_KEYS = ['phone', 'email', 'address'] as const;
/** True while the form still holds the sample of its type. */
const isSample = (o: Options) => { const s = sampleOf(o.type as TypeId); return [...SAMPLE_KEYS, ...CONTACT_KEYS].every(k => o[k] === s[k]); };
/** A sample picture: its placeholder until the file has been fetched, then the file itself. */
const pic = (p: SamplePic, got: ReadonlyMap<string, Img>): Img => got.get(p.file) ?? { src: p.lqip, w: p.w, h: p.h, alt: '' };
for (const p of [CAFE_HOME, ...CAFE_PRODUCTS.map(x => x.pic)]) SAMPLE_SRCS.add(p.lqip);
/** The sample's menu or services as product rows, so a new visitor sees the editor filled. */
const rowsFrom = (o: Options, next: () => number, got: ReadonlyMap<string, Img> = new Map()): Row[] => (o.type === 'cafe'
  ? CAFE_PRODUCTS.map(x => ({ key: next(), name: x.name, price: x.price, note: x.note, img: pic(x.pic, got), tag: x.tag, order: '' }))
  : content({ ...o, photos: [], logo: null }).items.map(x => ({ key: next(), name: x.name, price: x.price, note: x.note, img: null, tag: '', order: '' })));
const extrasFrom = (t: TypeId, next: () => number): Extra[] => (t === 'cafe'
  ? CAFE_EXTRAS.map(x => ({ id: next(), head: x.head, text: x.text, type: x.type, page: x.page, by: 'you' as const, pageBy: 'you' as const }))
  : []);
const photosFrom = (t: TypeId, got: ReadonlyMap<string, Img>): Img[] => (t === 'cafe' ? [pic(CAFE_HOME, got)] : []);
/** Fetches the sample's photos from this site (home photo first) as data URLs, the form the pages and exports use. */
async function fetchPic(p: SamplePic): Promise<Img | null> {
  try {
    const r = await fetch(`/samples/cafe/${p.file}`);
    if (!r.ok) return null;
    const b = await r.blob();
    const src = await new Promise<string>((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = () => no(fr.error); fr.readAsDataURL(b); });
    return /^data:image\/webp;base64,/.test(src) ? { src, w: p.w, h: p.h, alt: '' } : null;
  } catch { return null; }
}
const NO_PICS: Readonly<Record<string, SlotPic>> = Object.freeze({});
const blank = (key: number): Row => ({ key, name: '', price: '', note: '', img: null, tag: '', order: '' });

const sheets = new WeakMap<Page, CSSStyleSheet>();
const sheetOf = (p: Page) => { let s = sheets.get(p); if (!s) { s = new CSSStyleSheet(); s.replaceSync(p.css); sheets.set(p, s); } return s; };
/** Draws a page into a shadow root. Links to the site's own pages switch the preview; other links and forms do nothing
 * here, so the preview never leaves this page. */
function Shadow({ p, width, className, still = false, go, slots, owned }: { p: Page; width: number | null; className: string; still?: boolean; go?: (href: string) => void; slots?: SlotHooks; owned?: ReadonlySet<string> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sh = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    const fit = () => {
      const s = new CSSStyleSheet(), z = width ? Math.max(0.1, (el.clientWidth || 200) / width) : 1;
      s.replaceSync(':host{display:block}' + (width ? `.pg{width:${width}px;zoom:${z.toFixed(4)}}` : '') + (still ? STILL : '') + (slots ? SLOT_CSS : ''));
      sh.adoptedStyleSheets = [sheetOf(p), s];
    };
    fit();
    sh.replaceChildren(toDom(p.tree, document));
    const click = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href') ?? '';
      if (go && PAGE_HREF.test(href)) go(href);
    };
    const submit = (e: Event) => e.preventDefault();
    sh.addEventListener('click', click); sh.addEventListener('submit', submit);
    const disarm = slots ? armSlots(sh, slots, owned) : null;
    const ro = width ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); disarm?.(); sh.removeEventListener('click', click); sh.removeEventListener('submit', submit); };
  }, [p, width, still, go, slots, owned]);
  return still ? <div ref={ref} className={className} inert aria-hidden="true" /> : <div ref={ref} className={className} />;
}

export default function WebsiteMaker({ name }: { name: string }) {
  const keyRef = useRef(1);
  const next = () => keyRef.current++;
  const [form, setForm] = useState<Options>(MAKER_DEFAULTS);
  const [opts, setOpts] = useState<Options>(MAKER_DEFAULTS);
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(MAKER_DEFAULTS, () => keyRef.current++));
  const [extras, setExtras] = useState<Extra[]>(() => extrasFrom('cafe', () => keyRef.current++));
  const [off, setOff] = useState<PageKind[]>([]);
  const [formMode, setFormMode] = useState<'email' | 'url' | 'none'>('email');
  const [formUrl, setFormUrl] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [siteUrl, setSiteUrl] = useState('');
  const [photos, setPhotos] = useState<Img[]>(() => photosFrom('cafe', new Map()));
  const got = useRef(new Map<string, Img>());
  const [logo, setLogo] = useState<Img | null>(null);
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const [sel, setSel] = useState(0);
  const [pageAt, setPageAt] = useState('index');
  const [view, setView] = useState<'desk' | 'phone'>('desk');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<Record<string, Record<string, SlotPic>>>({});
  const slotFor = useRef<{ slot: string; ratio: number } | null>(null), slotImg = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  const heads = useRef<Heads | null>(null);
  const imgRef = useRef<HTMLInputElement>(null), logoRef = useRef<HTMLInputElement>(null), csvRef = useRef<HTMLInputElement>(null), contentRef = useRef<HTMLInputElement>(null), rowImg = useRef<HTMLInputElement>(null);
  const rowFor = useRef<number | null>(null);

  const t = opts.type as TypeId;
  const set = PAGE_SETS[t] ?? (['home', 'offer', 'about', 'visit'] as PageKind[]);
  const placed = extras.filter(x => x.type && x.page && x.text.trim());
  const site: SiteIn = useMemo(() => ({
    brief: { ...opts, items: '' },
    products: rows.filter(r => r.name.trim()).slice(0, MAX_ITEMS).map(({ key: _k, ...r }) => r),
    extras: placed.map(x => ({ head: x.head.slice(0, 60), lines: x.text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 20).map(l => l.slice(0, 400)), page: x.page!, type: x.type! })),
    form: formMode === 'none' ? null : formMode === 'url' ? formUrl.trim() : '',
    off, privacy, url: siteUrl.trim() || null,
  }), [opts, rows, placed, formMode, formUrl, off, privacy, siteUrl]);

  const gen = useMemo(() => {
    const t0 = performance.now();
    try {
      const d = designs(site, { photos, logo }, seen);
      return { d, err: '', ms: Math.round(performance.now() - t0) };
    } catch (e) { return { d: null, err: errorText(e), ms: 0 }; }
  }, [site, photos, logo, seen]);
  // Pictures dropped on the preview's boxes (part 6E), per design: they change that design only.
  const optKey = gen.d?.results.length ? fpText(gen.d.results[Math.min(sel, gen.d.results.length - 1)]!.fp) : '';
  const mine = over[optKey] ?? NO_PICS;
  const built = useMemo(() => {
    if (!gen.d || !gen.d.results.length) return null;
    try { return withPictures(build(gen.d, sel), mine); } catch { return null; }
  }, [gen.d, sel, mine]);
  const cur = built?.pages.find(p => p.slug === pageAt) ?? built?.pages[0];

  const regenerate = (o: Partial<Options> = {}, more = false) => {
    const nx = { ...form, ...o, pick: 0 };
    setSeen(more && gen.d ? seenWith(seen, { ...gen.d, content: gen.d.content } as unknown as Generated) : new Set());
    setForm(nx); setOpts(nx); setSel(0); setMsg(null);
  };
  const setF = <K extends keyof Options>(k: K, v: Options[K]) => setForm(f => {
    const own = isSample(f) && ['name', 'tag', 'sub', 'features'].includes(k);
    return { ...f, ...(own ? { area: '', hours: '', items: '', audience: '', langs: '', ...(f.type === 'cafe' ? { phone: '', email: '', address: '' } : {}) } : {}), [k]: v };
  });
  const pickType = (ty: TypeId) => {
    const empty = !form.name && !form.tag && !form.sub && !form.features;
    if (isSample(form) || empty) {
      const o = { ...form, ...sampleOf(ty) };
      setRows(rowsFrom(o, next, got.current)); setExtras(extrasFrom(ty, next));
      setPhotos(ps => [...ps.filter(x => !isSamplePic(x)), ...photosFrom(ty, got.current)].slice(0, MAX_PHOTOS));
      regenerate(o);
    }
    else regenerate({ type: ty });
    setOff([]); setPageAt('index');
  };
  const sample = isSample(opts);
  /** A photo that came with the sample (its placeholder or the fetched file). */
  const isSamplePic = (x: Img) => SAMPLE_SRCS.has(x.src);
  // The café sample's photos load once the tool has opened, all at once, and replace their placeholders in one update
  // (Sebin, 12-22: one update per photo redrew the six designs 18 times and the preview jumped). Each replaces its
  // placeholder only where the placeholder is still in use, so a picture the user changed stays theirs.
  useEffect(() => {
    let live = true;
    const pics = [CAFE_HOME, ...CAFE_PRODUCTS.map(x => x.pic)];
    void Promise.all(pics.map(fetchPic)).then(imgs => {
      if (!live) return;
      const by = new Map<string, Img>();
      imgs.forEach((img, i) => { if (img) { const p = pics[i]!; got.current.set(p.file, img); SAMPLE_SRCS.add(img.src); by.set(p.lqip, img); } });
      if (!by.size) return;
      setPhotos(ps => ps.map(x => by.get(x.src) ?? x));
      setRows(rs => rs.map(r => { const img = r.img && by.get(r.img.src); return img ? { ...r, img } : r; }));
    });
    return () => { live = false; };
  }, []);

  // ---- Products.
  const patchRow = (key: number, p: Partial<ProductIn>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)));
  const move = (i: number, to: number) => setRows(rs => { if (to < 0 || to >= rs.length) return rs; const c = [...rs]; const [x] = c.splice(i, 1); c.splice(to, 0, x!); return c; });
  const moveFocus = (i: number, to: number) => {
    move(i, to);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-row="${to}"] [data-mv="${to > i ? 'down' : 'up'}"]`)?.focus());
  };
  const onDrop = (e: DragEvent, i: number) => { e.preventDefault(); if (drag != null && drag !== i) move(drag, i); setDrag(null); };
  const addRow = () => { if (rows.length >= MAX_ITEMS) return; const k = next(); setRows(rs => [...rs, blank(k)]); requestAnimationFrame(() => document.getElementById(`smn-${k}`)?.focus()); };
  const rowPicture = async (f: File | undefined) => {
    const k = rowFor.current;
    if (!f || k == null) return;
    try { const img = await readPicture(f); patchRow(k, { img }); toast('Picture added'); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  const importProducts = async (f: File | undefined) => {
    if (!f) return;
    try {
      const { products, skipped } = readProductsCsv(await f.text(), rows);
      setRows(products.map(p => ({ ...p, key: next() })));
      setMsg({ kind: skipped ? 'warn' : 'ok', text: `${products.length} products read from ${f.name}.` + (skipped ? ` ${skipped} rows skipped (no name, or an order link that is not tel:, mailto: or https://wa.me/).` : '') });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };

  // Part 3: the content CSV comes back in (edit it, load it, export, replace the files online).
  const importContent = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = readContentCsv(await f.text(), form, rows.map(({ key: _k, ...x }) => x));
      if (r.products) setRows(r.products.map(p => ({ ...p, key: next() })));
      regenerate(r.opts);
      const notes = [r.skipped ? `${r.skipped} products skipped (no name).` : '', r.ignored ? `${r.ignored} rows for stats, quotes, plans, questions or logos left out: the Website maker has no place for them; add them as extra text instead.` : ''].filter(Boolean);
      setMsg({ kind: notes.length ? 'warn' : 'ok', text: `Content read from ${f.name}${r.products ? `, with ${r.products.length} products` : ''}. ${notes.join(' ')}`.trim() });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };

  // ---- Extra text: blink-8M suggests the page and section; the user sees and can change both.
  const embed = async (texts: string[]) => (await browserCtx.run('static-embed-lite', { op: 'embed', texts })).vectors as Float32Array[];
  const suggest = async () => {
    const todo = extras.filter(x => x.text.trim());
    if (!todo.length) return;
    setBusy(`Loading the text model (about ${MODEL_MB} MB, once)…`);
    try {
      if (!heads.current) {
        const [{ loadTextHead }, j] = await Promise.all([import('@/engines/textheads/heads'), import('@/engines/sitegen/heads.json')]);
        heads.current = { section: loadTextHead(j.default.section), page: loadTextHead(j.default.page) };
      }
      const vecs = await embed(todo.map(x => x.text));
      const items = rows.map(r => r.name).filter(Boolean);
      const fixed = todo.map(x => (x.pageBy === 'you' ? x.page : null));
      const res = placeBlocks(todo.map(x => x.text), vecs, t, heads.current, items, fixed);
      const by = new Map(todo.map((x, i) => [x.id, res[i]!]));
      setExtras(xs => xs.map(x => {
        const r = by.get(x.id);
        if (!r) return x;
        return { ...x, type: x.by === 'you' ? x.type : r.type, by: x.by === 'you' ? 'you' : r.typeBy, page: x.pageBy === 'you' ? x.page : r.page, pageBy: x.pageBy === 'you' ? 'you' : r.pageBy };
      }));
      const unsure = res.filter((r, i) => (!r.type && todo[i]!.by !== 'you') || (!r.page && todo[i]!.pageBy !== 'you')).length;
      setMsg(unsure ? { kind: 'warn', text: `${unsure} ${unsure === 1 ? 'block needs' : 'blocks need'} you to choose a section or page. A block shows on the site once both are chosen.` } : { kind: 'ok', text: 'Every block has a section and a page. Check them below.' });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  };
  const patchExtra = (id: number, p: Partial<Extra>) => setExtras(xs => xs.map(x => (x.id === id ? { ...x, ...p } : x)));

  // ---- Photos and logo for the home page.
  const addPhotos = async (fs: File[]) => {
    try {
      const room = MAX_PHOTOS - photos.length, add: Img[] = [];
      for (const f of fs.slice(0, Math.max(0, room))) add.push(await readPicture(f));
      setPhotos(p => [...p, ...add].slice(0, MAX_PHOTOS)); setSel(0);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };

  // ---- Export.
  const base = fileBase(opts.name);
  const fontCss = async () => (cur ? embeddedFonts(document, familiesOf(cur.page.F.hd, cur.page.F.bd, cur.page.F.ui ?? '')) : '');
  const exportSite = async () => {
    if (!built) return;
    setBusy('Packing the site…');
    try {
      const families = cur ? familiesOf(cur.page.F.hd, cur.page.F.bd, cur.page.F.ui ?? '') : [];
      const [fontFaces, { siteNotices }] = await Promise.all([fontCss(), import('./notices')]);
      const out = packSite(built, base, { fontFaces, notices: fontFaces ? siteNotices(built, families, 'inside each page') : [] });
      saveFile(out.name, out.bytes, out.kind === 'zip' ? 'application/zip' : 'text/html');
      setMsg({ kind: 'ok', text: `${out.name}: ${built.pages.length} ${built.pages.length === 1 ? 'page' : 'pages'}, pictures ${out.inline ? 'inside the pages' : 'in images/'}.` });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  };
  // React and Vue (round 12, part 2): the code that makes them, and Prettier, load only when one of these is asked for.
  const exportFramework = async (fw: 'react' | 'vue', kind: 'source' | 'ready') => {
    if (!built) return;
    const F = fw === 'react' ? 'React' : 'Vue';
    setBusy(`Making the ${F} ${kind === 'source' ? 'source project' : 'site'}…`);
    try {
      const { frameworkZip } = await import('./frameworks');
      const out = await frameworkZip(fw, kind, built, base);
      saveFile(out.name, out.bytes, 'application/zip');
      setMsg({ kind: 'ok', text: `${out.name}: ${F}, ${kind === 'source' ? 'a Vite project (see README.md to run and build it)' : 'ready to upload as it is'}, ${out.files} files.` });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    finally { setBusy(''); }
  };
  const go = useMemo(() => (href: string) => setPageAt(href.replace(/\.html.*$/, '')), []);
  // ---- Drop-to-replace (part 6E). A product's box changes that product's own picture (its row, every design); the
  // hero and gallery boxes change this design only, cropped to the box's shape.
  // The file and focus point behind each dropped picture (this design and box), so a drag or an arrow key can move the crop.
  const srcs = useRef(new Map<string, { f: Blob; x: number; y: number }>());
  const place = async (slot: string, f: Blob, ratio: number, x = 0.5, y = 0.5) => {
    const img = await readSlotPicture(f, slot, ratio, { x, y });
    srcs.current.set(`${optKey}|${slot}`, { f, x, y });
    setOver(o => ({ ...o, [optKey]: { ...(o[optKey] ?? {}), [slot]: { src: img.src, w: img.w, h: img.h } } }));
  };
  const putSlot = async (slot: string, f: File, ratio: number) => {
    try {
      const bad = slotFileError(f);
      if (bad) { setMsg({ kind: 'err', text: bad }); return; }
      if (slot.startsWith('item-')) {
        const r = rows.filter(x => x.name.trim()).slice(0, MAX_ITEMS)[Number(slot.slice(5)) - 1];
        if (!r) return;
        patchRow(r.key, { img: await readPicture(f) });
        setMsg(null); toast(`Picture of ${r.name} changed`);
        return;
      }
      if (!OPTION_SLOT.test(slot) || !optKey) return;
      await place(slot, f, ratio);
      setMsg(null);
      toast(`${slotName(slot)[0]!.toUpperCase()}${slotName(slot).slice(1)} changed in this design`);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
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
  const enc = (s: string) => new TextEncoder().encode(s);

  return (
    <div className="page">
      <ToolHead name="Make a website for your café or shop" hook="You get your site as HTML files or a React or Vue code zip, free, to host on your own domain." sub="Fill in your business, add products with photos and prices, pick a design and export the whole site. Pages are built by hand-written rules, not by a generative AI model, and the same input always gives the same site. A small model on your device only suggests where extra paragraphs of your own text go, and you see every suggestion. Nothing you add leaves this device." />
      <div className="work ugw">
        <div className="card stack ug2">
          <div><label htmlFor="smty">Business type</label><select id="smty" className="field" value={form.type} onChange={e => pickType(e.target.value as TypeId)}>{TYPE_IDS.map(x => <option key={x} value={x}>{TYPE_NAMES[x]}</option>)}</select></div>
          {sample ? <div className="spread ugsam"><p className="note m0">Sample ({TYPE_NAMES[opts.type]}): {opts.name} and its products are made up. Replace them with your own.{opts.type === 'cafe' ? <> {SAMPLE_PHOTO_NOTE} <a href="/licenses#sample-photos">Photo credits</a>.</> : null}</p><button className="btn sm" onClick={() => { const e = { ...EMPTY, type: form.type, goal: form.goal }; setRows([]); setExtras([]); setPhotos(ps => ps.filter(x => !isSamplePic(x))); setForm(e); setOpts(e); setSel(0); setMsg(null); }}>Clear sample</button></div> : null}
          <div className="note m0">Every field is optional. A field you leave empty adds nothing to the site.</div>
          <div><label htmlFor="smn">Business name</label><input id="smn" className="field" maxLength={300} value={form.name} onChange={e => setF('name', e.target.value)} /></div>
          <div><label htmlFor="smt">Headline</label><input id="smt" className="field" maxLength={300} value={form.tag} onChange={e => setF('tag', e.target.value)} /></div>
          <div><label htmlFor="sms">One-line offer</label><textarea id="sms" className="ugta" maxLength={1000} value={form.sub} onChange={e => setF('sub', e.target.value)} /></div>
          <div><label htmlFor="smf">Features <span className="note inl">one per line, Title: description</span></label><textarea id="smf" className="ugtb" maxLength={4000} value={form.features} onChange={e => setF('features', e.target.value)} /></div>
          <details className="ugd" open={!!(form.area || form.hours || form.phone || form.email || form.address) || undefined}>
            <summary>Place and contact</summary>
            <div className="stack">
              <div><label htmlFor="sma">Area or location</label><input id="sma" className="field" maxLength={300} value={form.area} onChange={e => setF('area', e.target.value)} /></div>
              <div><label htmlFor="smh">Opening hours <span className="note inl">one per line, Days: times</span></label><textarea id="smh" className="ugta" maxLength={2000} value={form.hours} onChange={e => setF('hours', e.target.value)} /></div>
              <div className="row">
                <div className="grow"><label htmlFor="smp">Phone</label><input id="smp" className="field" type="tel" maxLength={60} value={form.phone} onChange={e => setF('phone', e.target.value)} /></div>
                <div className="grow"><label htmlFor="sme">Email</label><input id="sme" className="field" type="email" maxLength={200} value={form.email} onChange={e => setF('email', e.target.value)} /></div>
              </div>
              <div><label htmlFor="smad">Address</label><textarea id="smad" className="ugta" maxLength={400} value={form.address} onChange={e => setF('address', e.target.value)} /></div>
              <div><label htmlFor="smau">Who it's for</label><input id="smau" className="field" maxLength={600} value={form.audience} onChange={e => setF('audience', e.target.value)} /></div>
            </div>
          </details>

          <fieldset className="smfs"><legend>Products <span className="note inl">{rows.length} of {MAX_ITEMS}</span></legend>
            <p className="note m0">Drag a row by its ⠿ grip, or use Up and Down, to change the order. Pictures stay on this device and are scaled to 800 px. A picture grid shows only when every product has a picture.</p>
            <ol className="smrows">{rows.map((r, i) => (
              <li key={r.key} data-row={i} className={drag === i ? 'smrow drag' : 'smrow'} onDragOver={e => e.preventDefault()} onDrop={e => onDrop(e, i)} onDragEnd={() => setDrag(null)}>
                <div className="smrg">
                  <div><label htmlFor={`smn-${r.key}`}>Name</label><input id={`smn-${r.key}`} className="field" maxLength={80} value={r.name} onChange={e => patchRow(r.key, { name: e.target.value })} /></div>
                  <div><label htmlFor={`smpr-${r.key}`}>Price</label><input id={`smpr-${r.key}`} className="field" maxLength={40} placeholder="AED 14, from 50, 40 (was 55)" value={r.price} onChange={e => patchRow(r.key, { price: e.target.value })} /></div>
                  <div><label htmlFor={`smtg-${r.key}`}>Group</label><input id={`smtg-${r.key}`} className="field" maxLength={30} placeholder="Hot drinks" value={r.tag} onChange={e => patchRow(r.key, { tag: e.target.value })} /></div>
                  <div className="smwide"><label htmlFor={`smno-${r.key}`}>Note</label><input id={`smno-${r.key}`} className="field" maxLength={300} value={r.note} onChange={e => patchRow(r.key, { note: e.target.value })} /></div>
                  <div className="smwide"><label htmlFor={`smor-${r.key}`}>Order link <span className="note inl">optional: tel:, mailto: or https://wa.me/</span></label><input id={`smor-${r.key}`} className="field" maxLength={400} value={r.order} aria-invalid={!!r.order && !/^(?:tel:|mailto:|https:\/\/wa\.me\/)/.test(r.order)} onChange={e => patchRow(r.key, { order: e.target.value.trim() })} /></div>
                </div>
                <div className="row smra">
                  {/* Only this grip starts a drag, so typing or selecting text in the fields never moves the row. The
                      keyboard and screen-reader way to move a row is Up and Down. */}
                  <span className="smgrip" draggable aria-hidden="true" title="Drag to move" onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); setDrag(i); }} onDragEnd={() => setDrag(null)}>⠿</span>
                  <button className="btn sm" onClick={() => { rowFor.current = r.key; rowImg.current?.click(); }}>{r.img ? 'Change picture' : 'Add picture'}</button>
                  {r.img ? <button className="btn sm" onClick={() => patchRow(r.key, { img: null })}>Remove picture</button> : null}
                  <button className="btn sm" data-mv="up" disabled={i === 0} aria-label={`Move ${r.name || 'row ' + (i + 1)} up`} onClick={() => moveFocus(i, i - 1)}>Up</button>
                  <button className="btn sm" data-mv="down" disabled={i === rows.length - 1} aria-label={`Move ${r.name || 'row ' + (i + 1)} down`} onClick={() => moveFocus(i, i + 1)}>Down</button>
                  <button className="btn sm" disabled={rows.length >= MAX_ITEMS} aria-label={`Duplicate ${r.name || 'row ' + (i + 1)}`} onClick={() => setRows(rs => { const c = [...rs]; c.splice(i + 1, 0, { ...r, key: next() }); return c.slice(0, MAX_ITEMS); })}>Duplicate</button>
                  <button className="btn sm" aria-label={`Remove ${r.name || 'row ' + (i + 1)}`} onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))}>Remove</button>
                </div>
              </li>))}</ol>
            <div className="row">
              <button className="btn sm" disabled={rows.length >= MAX_ITEMS} onClick={addRow}>Add product</button>
              <button className="btn sm" disabled={!built} onClick={() => built && saveFile(base + '-products.csv', enc('﻿' + productsCsv(built)), 'text/csv')}>Export products CSV</button>
              <button className="btn sm" onClick={() => csvRef.current?.click()}>Import products CSV</button>
            </div>
            <input ref={rowImg} type="file" accept={IMG_TYPES.join(',')} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void rowPicture(f); }} />
            <input ref={csvRef} type="file" accept=".csv,text/csv" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void importProducts(f); }} />
          </fieldset>

          <fieldset className="smfs"><legend>More of your own text <span className="note inl">optional</span></legend>
            <p className="note m0">Add paragraphs such as how a visit works, your story or your rules. The text model suggests a section and a page; a block shows on the site only once both are chosen.</p>
            {extras.map((x, i) => (
              <div key={x.id} className="smx stack">
                <div><label htmlFor={`smxh-${x.id}`}>Heading <span className="note inl">optional</span></label><input id={`smxh-${x.id}`} className="field" maxLength={60} value={x.head} onChange={e => patchExtra(x.id, { head: e.target.value })} /></div>
                <div><label htmlFor={`smxt-${x.id}`}>Text {i + 1}</label><textarea id={`smxt-${x.id}`} className="ugta" maxLength={4000} value={x.text} onChange={e => patchExtra(x.id, { text: e.target.value, ...(x.by === 'you' ? {} : { type: null, by: 'none' }), ...(x.pageBy === 'you' ? {} : { page: null, pageBy: 'none' }) })} /></div>
                <div className="row">
                  <div className="grow"><label htmlFor={`smxs-${x.id}`}>Section</label>
                    <select id={`smxs-${x.id}`} className="field" value={x.type ?? ''} onChange={e => patchExtra(x.id, { type: (e.target.value || null) as TextType | null, by: 'you' })}>
                      <option value="">Choose</option>{TEXT_TYPES.map(k => <option key={k} value={k}>{TYPE_LABEL[k]}</option>)}</select></div>
                  <div className="grow"><label htmlFor={`smxp-${x.id}`}>Page</label>
                    <select id={`smxp-${x.id}`} className="field" value={x.page ?? ''} onChange={e => patchExtra(x.id, { page: (e.target.value || null) as PageKind | null, pageBy: 'you' })}>
                      <option value="">Choose</option>{pageChoices(x.type, set).map(k => <option key={k} value={k}>{pageName(k, t).title}</option>)}</select></div>
                </div>
                <div className="spread"><span className="note m0">{x.type && x.page ? `Shows on ${pageName(x.page, t).title}${x.by === 'you' && x.pageBy === 'you' ? '' : ' (suggested; change it if it is wrong)'}.` : 'Not on the site until you choose a section and a page.'}</span>
                  <button className="btn sm" onClick={() => setExtras(xs => xs.filter(y => y.id !== x.id))}>Remove text {i + 1}</button></div>
              </div>))}
            <div className="row">
              <button className="btn sm" disabled={extras.length >= MAX_EXTRAS} onClick={() => setExtras(xs => [...xs, { id: next(), head: '', text: '', type: null, page: null, by: 'none', pageBy: 'none' }])}>Add text</button>
              <button className="btn sm" disabled={!extras.some(x => x.text.trim()) || !!busy} onClick={() => void suggest()}>{busy.startsWith('Loading the text') ? busy : 'Suggest sections and pages'}</button>
            </div>
          </fieldset>

          <fieldset className="smfs"><legend>Pages</legend>
            <div className="stack">{set.filter(k => k !== 'home').map(k => <label key={k} className="ck m0"><input type="checkbox" checked={!off.includes(k)} onChange={e => setOff(o => (e.target.checked ? o.filter(x => x !== k) : [...o, k]))} /> {pageName(k, t).title}</label>)}
              <p className="note m0">A page shows only when it has something on it.</p>
              <label className="ck m0"><input type="checkbox" checked={privacy} onChange={e => setPrivacy(e.target.checked)} /> Privacy notice page (a template, not legal advice)</label></div>
          </fieldset>
          <fieldset className="smfs"><legend>Contact form</legend>
            <Seg label="Where messages go" value={formMode} onChange={setFormMode} options={[['email', 'Your email'], ['url', 'Your form service'], ['none', 'No form']]} />
            {formMode === 'url' ? <div><label htmlFor="smfu">Form address <span className="note inl">an https address from your form service</span></label><input id="smfu" className="field" maxLength={300} placeholder="https://" value={formUrl} onChange={e => setFormUrl(e.target.value)} /></div> : null}
            <p className="note m0">{formMode === 'email' ? (form.email ? `The form opens the visitor's email app, addressed to ${form.email}.` : 'Add your email under Place and contact for a form.') : formMode === 'url' ? 'The form sends to that address. The page says so under the form.' : 'No form on the site.'}</p>
          </fieldset>
          <div><label htmlFor="smurl">Your site's address <span className="note inl">optional: for the sitemap and search engines</span></label><input id="smurl" className="field" maxLength={200} placeholder="https://www.example.com" value={siteUrl} onChange={e => setSiteUrl(e.target.value)} /></div>

          <div><label htmlFor="smi">Photos for the home page <span className="note inl">stay on this device</span></label>
            <div className="row">
              <button id="smi" className="btn sm" disabled={photos.length >= MAX_PHOTOS} onClick={() => imgRef.current?.click()}>Add photos</button>
              {photos.length ? <button className="btn sm" onClick={() => setPhotos([])}>Remove all photos</button> : <span className="note m0">Without one, pages use artwork drawn from your colours.</span>}
              <button className="btn sm" onClick={() => logoRef.current?.click()}>{logo ? 'Change logo' : 'Add logo'}</button>
              {logo ? <button className="btn sm" onClick={() => setLogo(null)}>Remove logo</button> : null}
            </div>
            <input ref={imgRef} type="file" multiple accept={IMG_TYPES.join(',')} hidden onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void addPhotos(f); }} />
            <input ref={logoRef} type="file" accept={IMG_TYPES.join(',')} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readPicture(f).then(setLogo, er => setMsg({ kind: 'err', text: errorText(er) })); }} /></div>
          <div className="row">
            <div className="grow"><label htmlFor="smy">Style</label><select id="smy" className="field" value={form.style} onChange={e => regenerate({ style: e.target.value as Options['style'] })}><option value="auto">Match the business</option>{FAMILY_IDS.map(f => <option key={f} value={f}>{FAMILIES[f].name}</option>)}</select></div>
            <label className="ck"><input type="checkbox" checked={form.dark} onChange={e => regenerate({ dark: e.target.checked })} /> Dark version</label>
          </div>
          <div className="row">
            <button className="btn" onClick={() => regenerate({ seed: nextSeed(opts.seed) }, true)}>More designs</button>
            <button className="btn p" onClick={() => regenerate()}>Update designs</button>
          </div>
          <Msg m={msg ?? (gen.err ? { kind: 'err', text: gen.err } : null)} />
        </div>

        <div className="card ug1">
          <div className="ugth">{gen.d?.results.map((x, i) => (
            <div key={i} className="ugtw">
              <button className={i === sel ? 'ugt on' : 'ugt'} aria-pressed={i === sel} onClick={() => setSel(i)}>
                <Shadow p={x.page} width={DESK} className="ugs" still /><span>Design {i + 1}</span>
              </button>
              <small className="ugfp">{fpText(x.fp, x.order)}</small>
            </div>))}</div>
          <div className="spread ugbar">
            <Seg label="Preview width" value={view} onChange={setView} options={[['desk', 'Desktop'], ['phone', 'Phone']]} />
            <button className="btn sm p" disabled={!built || !!busy} onClick={() => void exportSite()}>{busy.startsWith('Packing') ? busy : 'Export site'}</button>
          </div>
          {built ? <div className="row ugbar2" role="tablist" aria-label="Pages">{built.pages.map(p => (
            <button key={p.slug} role="tab" aria-selected={p.slug === cur?.slug} className={p.slug === cur?.slug ? 'btn sm p' : 'btn sm'} onClick={() => setPageAt(p.slug)}>{p.title}</button>))}</div> : null}
          <div className="row ugbar2">
            <span className="note m0">Design</span>
            <button className="btn sm" disabled={!cur} onClick={() => cur && saveFile(base + '-tokens.json', enc(JSON.stringify(tokens(cur.page), null, 2)), 'application/json')}>Tokens JSON</button>
            <button className="btn sm" disabled={!cur} onClick={() => cur && saveFile(base + '-theme.css', enc(cssVars(cur.page)), 'text/css')}>CSS variables</button>
            <button className="btn sm" disabled={!cur} onClick={() => cur && saveFile(base + '-tailwind-theme.css', enc(tailwindTheme(cur.page)), 'text/css')}>Tailwind theme</button>
            <span className="note m0 ml10">Content</span>
            <button className="btn sm" disabled={!built} onClick={() => built && saveFile(base + '-content.csv', enc('﻿' + toCsv(built.content)), 'text/csv')}>Content CSV</button>
            <button className="btn sm" onClick={() => contentRef.current?.click()}>Import content CSV</button>
            <input ref={contentRef} type="file" accept=".csv,text/csv" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void importContent(f); }} />
          </div>
          <div className="row ugbar2" role="group" aria-label="Export as code">
            <span className="note m0">React</span>
            <button className="btn sm" disabled={!built || !!busy} onClick={() => void exportFramework('react', 'source')}>Source project</button>
            <button className="btn sm" disabled={!built || !!busy} onClick={() => void exportFramework('react', 'ready')}>Ready to deploy</button>
            <span className="note m0 ml10">Vue</span>
            <button className="btn sm" disabled={!built || !!busy} onClick={() => void exportFramework('vue', 'source')}>Source project</button>
            <button className="btn sm" disabled={!built || !!busy} onClick={() => void exportFramework('vue', 'ready')}>Ready to deploy</button>
            {busy.startsWith('Making') ? <span className="note m0" role="status">{busy}</span> : null}
          </div>
          <p className="note">{built ? `${built.pages.length} ${built.pages.length === 1 ? 'page' : 'pages'} · ${built.content.items.length} products · ${placed.length} of ${extras.length} text blocks placed${hydrated ? ` · ${gen.ms} ms` : ''}` : ''}</p>
          <p className="note m0">Drop a photo on the main picture, a gallery photo or a product picture, or click it (Tab and Enter work too). PNG, JPEG, WebP or GIF up to 4 MB, cropped to the box on this device. The main picture and gallery photos change in this design only; drag your photo or use the arrow keys to choose the part shown.</p>
          {Object.keys(mine).length ? <div className="row">{Object.keys(mine).sort().map(k => <button key={k} className="btn sm" onClick={() => unSlot(k)}>{slotUndo(k)}</button>)}</div> : null}
          {cur ? <Shadow p={cur.page} width={view === 'desk' ? DESK : null} className={view === 'desk' ? 'ugpv' : 'ugpv phone'} go={go} slots={slotHooks} owned={owned} /> : null}
          <input ref={slotImg} type="file" accept={SLOT_TYPES.join(',')} hidden onChange={e => { const f = e.target.files?.[0], t = slotFor.current; e.target.value = ''; if (f && t) void putSlot(t.slot, f, t.ratio); }} />
          <p className="note">Pages you make are yours, free of any copyright from us. No credit needed. You need the rights to the text, photos and logos you add.</p>
        </div>
      </div>
    </div>
  );
}
