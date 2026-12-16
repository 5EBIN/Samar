'use client';
// Background remover page (group 11 part 3; touch-ups from Sebin's item 2, 2026-12-15). The cut-out runs only when
// asked, because the first run downloads the runtime and the model (kept for offline use); the sample picture is never
// cut out by itself. After the cut, the Keep and Erase brushes and the edge-softness slider change the mask in a
// preview (at most PREVIEW px on the long side); Save applies the same dabs and setting to the full-size photo.
import { useEffect, useMemo, useRef, useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import MakeOffline from '@/components/MakeOffline';
import Bar from '@/components/ui/Bar';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { browserCtx, errorText, readFiles } from '@/core/run';
import { saveFile } from '@/core/save';
import { DOWNLOAD_BYTES, MODEL, PERSON_DOWNLOAD_BYTES, PERSON_MODEL, RUNTIME } from '@/engines/bgmask';
import { finalMask, keptShare, SOFT_DEFAULT, SOFT_MAX, type Stroke } from '@/engines/bgmask/prep';
import { BUSY, cut, finish, MAX_STROKES, Options, unclear, type Cut } from './tool';

const SUBJECTS = [['object', 'Product or object'], ['person', 'Person']] as const;
const OUTPUTS = [['png', 'Transparent PNG'], ['jpeg-white', 'JPEG on white']] as const;
const BRUSHES = [['keep', 'Keep'], ['erase', 'Erase']] as const;
const MB = { object: Math.round(DOWNLOAD_BYTES / 1048576), person: Math.round(PERSON_DOWNLOAD_BYTES / 1048576) };
const PREVIEW = 900;

/** Nearest-pixel copy of the photo and its mask at preview size. */
function shrink(c: Cut) {
  const k = Math.min(1, PREVIEW / Math.max(c.width, c.height));
  const w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
  const rgba = new Uint8ClampedArray(w * h * 4), alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(c.height - 1, Math.floor((y + 0.5) / k));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(c.width - 1, Math.floor((x + 0.5) / k)), s = sy * c.width + sx, d = y * w + x;
      rgba.set(c.rgba.subarray(s * 4, s * 4 + 4), d * 4); alpha[d] = c.alpha[s]!;
    }
  }
  return { k, w, h, rgba, alpha };
}

export default function BackgroundRemover({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [subject, setSubject] = useState<Options['subject']>('object');
  const [output, setOutput] = useState<Options['output']>('png');
  const [soft, setSoft] = useState(SOFT_DEFAULT);
  const [brush, setBrush] = useState<'keep' | 'erase'>('erase');
  const [size, setSize] = useState(30);
  const [strokes, setStrokes] = useState<Stroke[][]>([]);
  const [pct, setPct] = useState<number | null>(null);
  const [cutOf, setCut] = useState<{ c: Cut; img: LoadedImage; subject: Options['subject'] } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const seq = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Stroke[] | null>(null);
  useEffect(() => { setCut(null); setStrokes([]); setMsg(null); setSaved(null); }, [img]);

  const pv = useMemo(() => (cutOf ? shrink(cutOf.c) : null), [cutOf]);
  const flat = useMemo(() => strokes.flat(), [strokes]);
  const mask = useMemo(() => (pv ? finalMask(pv.alpha, pv.w, pv.h, flat.map(s => ({ ...s, x: s.x * pv.k, y: s.y * pv.k, r: s.r * pv.k })), soft) : null), [pv, flat, soft]);
  const kept = mask ? keptShare(mask) : null;

  // Draws the preview: the photo with the current mask, over white for the JPEG output.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !pv || !mask) return;
    cv.width = pv.w; cv.height = pv.h;
    const g = cv.getContext('2d')!;
    const px = new Uint8ClampedArray(pv.rgba);
    for (let p = 0; p < mask.length; p++) {
      const a = Math.min(px[p * 4 + 3]!, mask[p]!);
      if (output === 'png') px[p * 4 + 3] = a;
      else { for (let c = 0; c < 3; c++) px[p * 4 + c] = Math.round((px[p * 4 + c]! * a + 255 * (255 - a)) / 255); px[p * 4 + 3] = 255; }
    }
    g.putImageData(new ImageData(px, pv.w, pv.h), 0, 0);
  }, [pv, mask, output]);

  const go = async () => {
    if (!img) return;
    const n = ++seq.current;
    setPct(0); setMsg(null); setStrokes([]); setSaved(null);
    try {
      const [f] = await readFiles([img.file]);
      const c = await cut(browserCtx, f!, p => { if (n === seq.current) setPct(p * 100); }, subject);
      if (n !== seq.current) return;
      setCut({ c, img, subject });
    } catch (e) { if (n === seq.current) setMsg({ kind: 'err', text: errorText(e) }); }
    finally { if (n === seq.current) setPct(null); }
  };
  const save = async () => {
    if (!cutOf) return;
    try {
      const o = Options.parse({ subject: cutOf.subject, output, soft, strokes: flat });
      const r = await finish(browserCtx, cutOf.c, cutOf.img.file.name, o);
      const f = r.files[0]!;
      saveFile(f.name, f.bytes, f.type);
      setSaved(f.bytes.length);
      setMsg({ kind: r.kind ?? 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };

  // Brush: dabs in the full-size photo's pixels, spaced a third of the brush apart along the pointer's path.
  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), c = cutOf!.c;
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, scale: c.width / r.width };
  };
  const dab = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = drawing.current;
    if (!cur || flat.length + cur.length >= MAX_STROKES) return;
    const p = at(e), r = (size / 2) * p.scale, keep = brush === 'keep', last = cur.at(-1);
    const steps = last ? Math.max(1, Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) / Math.max(1, r / 3))) : 1;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      cur.push({ x: last ? last.x + (p.x - last.x) * t : p.x, y: last ? last.y + (p.y - last.y) * t : p.y, r, keep });
    }
    setStrokes(s => [...s.slice(0, -1), [...cur]]);
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cutOf) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = [];
    setStrokes(s => [...s, []]);
    setSaved(null);
    dab(e);
  };
  const up = () => { drawing.current = null; setStrokes(s => s.filter(x => x.length)); };

  const ready = !!cutOf && cutOf.img === img && cutOf.subject === subject;
  const busy = kept != null && unclear(kept);

  return (
    <div className="page">
      <ToolHead name={name} sub="Get the subject of a photo on a transparent background. It runs in this tab; your photo never leaves your device." />
      <div className="work">
        <ImageInput onImage={setImg} />
        <div className="card stack">
          <p className="note m0">Works best on products and people on a simple background. Busy scenes (trees, landscapes) may need touch-ups. For several people, or people small in the background, Product or object gives better results.</p>
          <Seg label="Subject" value={subject} options={SUBJECTS} onChange={v => { setSubject(v as Options['subject']); setSaved(null); }} />
          <Seg label="Save as" value={output} options={OUTPUTS} onChange={v => { setOutput(v as Options['output']); setSaved(null); }} />
          <div className="row">
            <button className="btn p" disabled={!img || pct !== null} onClick={() => void go()}>Remove background</button>
            {ready && <button className="btn" onClick={() => void save()}>Save {output === 'png' ? 'PNG' : 'JPEG'}{saved != null ? ` (${kb(saved)})` : ''}</button>}
          </div>
          {pct !== null && <Bar percent={pct} label="Removing the background" />}
          {ready && pv && (
            <>
              {busy && <Msg m={{ kind: 'warn', text: `${BUSY} ${Math.round(kept! * 100)}% of it is kept now. Check the edges, and use Keep and Erase to fix it.` }} />}
              <div className={output === 'png' ? 'checker' : ''}>
                <canvas ref={canvas} className="bgx-out bgx-canvas"
                  role="img" aria-label={`The subject of ${cutOf.img.file.name} with the background removed. Draw on it with the brush to keep or erase parts.`}
                  onPointerDown={down} onPointerMove={e => { if (drawing.current) dab(e); }} onPointerUp={up} onPointerCancel={up} />
              </div>
              <Seg label="Brush" value={brush} options={BRUSHES} onChange={v => setBrush(v as 'keep' | 'erase')} />
              <label className="lbl">Brush size: {size} px
                <input type="range" min={4} max={120} step={2} value={size} onChange={e => setSize(Number(e.target.value))} />
              </label>
              <label className="lbl">Edge softness: {soft === 0 ? 'crisp' : soft === 1 ? 'as found' : `softer (${soft})`}
                <input type="range" min={0} max={SOFT_MAX} step={1} value={soft} onChange={e => { setSoft(Number(e.target.value)); setSaved(null); }} />
              </label>
              <div className="row">
                <button className="btn" disabled={!strokes.length} onClick={() => { setStrokes(s => s.slice(0, -1)); setSaved(null); }}>Undo brush</button>
                <button className="btn" disabled={!strokes.length} onClick={() => { setStrokes([]); setSaved(null); }}>Clear touch-ups</button>
              </div>
              <p className="note m0">Keep paints the photo back in; Erase makes it transparent. The brush needs a mouse, pen or finger; everything else works from the keyboard. The preview is smaller than your photo, and Save applies the same touch-ups at full size.</p>
            </>
          )}
          <Msg m={msg} />
          <p className="note m0">The first cut-out in each mode downloads the cutting engine and its model (about {MB[subject]} MB) and keeps them for next time. Fine hair, glass and see-through edges can come out soft or missed.{subject === 'person' ? ' Person mode finds people only, and works best when one person fills much of the photo.' : ''}</p>
          <MakeOffline files={[{ ...RUNTIME }, { ...MODEL }, { ...PERSON_MODEL }]} what="The background remover" />
          <p className="note m0">Models: U²-Net (u2netp), Apache-2.0, as converted to ONNX by rembg (MIT), for products and objects; Google's MediaPipe Selfie Segmentation, Apache-2.0, converted to ONNX by Localkit, for people. Notices are on the Licences page.</p>
        </div>
      </div>
    </div>
  );
}
