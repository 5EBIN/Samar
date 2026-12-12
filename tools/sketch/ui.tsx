'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { baseName, kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { saveFile } from '@/core/save';
import { accepts } from '../types';
import { cleanInk, grayOf, NO_LINES, shapes, sketch, svgText, trace, WORK_SIDE, type Ink } from './tool';

type View = 'png' | 'svg' | 'orig';
type Src = { file: File; url: string; gray: Float32Array; w: number; h: number };

export default function SketchToLineArt({ name }: { name: string }) {
  const [src, setSrc] = useState<Src | null>(null);
  const [sens, setSens] = useState(12);
  const [speck, setSpeck] = useState(12);
  const [res, setRes] = useState<Ink | null>(null);
  const [view, setView] = useState<View>('png');
  const [busy, setBusy] = useState<'' | 'load' | 'save'>('');
  const [msg, setMsg] = useState<MsgState>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const load = async (f: File | Blob, fileName?: string) => {
    const file = f instanceof File ? f : new File([f], fileName ?? 'sketch.jpg', { type: f.type });
    if (!accepts(sketch.accepts, file)) { setMsg({ kind: 'err', text: 'That is not an image.' }); return; }
    setBusy('load'); setMsg(null);
    try {
      const px = await runEngine('canvas', { op: 'pixels', image: await file.arrayBuffer(), maxSide: WORK_SIDE });
      const gray = grayOf(px.bytes!, px.width, px.height);
      setSrc(old => { if (old) URL.revokeObjectURL(old.url); return { file, url: URL.createObjectURL(file), gray, w: px.width, h: px.height }; });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const sample = async () => {
    setBusy('load');
    try { const r = await runEngine('canvas', { op: 'sampleSketch' }); await load(new File([r.bytes! as BlobPart], 'sketch-photo.jpg', { type: 'image/jpeg' })); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); setBusy(''); }
  };

  useEffect(() => { const f = takeHandFile(sketch.accepts); if (f) void load(f); }, []);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src.url); }, [src]);
  // Clean again 120 ms after the sliders stop, as the demo did.
  useEffect(() => {
    if (!src) return;
    const t = setTimeout(() => setRes(cleanInk(src.gray, src.w, src.h, sens / 100, speck)), res ? 120 : 0);
    return () => clearTimeout(t);
  }, [src, sens, speck]);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !res || view !== 'png') return;
    c.width = res.w; c.height = res.h;
    const x = c.getContext('2d');
    if (!x) return;
    const id = x.createImageData(res.w, res.h);
    for (let i = 0; i < res.ink.length; i++) { const v = res.ink[i] ? 17 : 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    x.putImageData(id, 0, 0);
  }, [res, view]);
  // Tracing only runs once the SVG is wanted.
  const [traced, setTraced] = useState<{ of: Ink; d: string; loops: number } | null>(null);
  useEffect(() => { if (res && view === 'svg' && traced?.of !== res) setTraced({ of: res, ...trace(res) }); }, [res, view, traced]);
  const svg = traced && traced.of === res ? traced : null;
  const inked = useMemo(() => (res ? res.ink.some(Boolean) : true), [res]);
  const info = !res ? '' : view === 'svg' && svg ? `${shapes(svg.loops)} · ${kb(svgText(res.w, res.h, svg.d).length)} SVG` : `${res.w}×${res.h}px`;

  const savePng = async () => {
    if (!res || !src) return;
    setBusy('save');
    try { const r = await runEngine('canvas', { op: 'ink', ink: res.ink, w: res.w, h: res.h }); saveFile(baseName(src.file.name) + '-clean.png', r.bytes!, 'image/png'); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy('');
  };
  const saveSvg = () => {
    if (!res || !src) return;
    const t = svg ?? trace(res);
    saveFile(baseName(src.file.name) + '.svg', new TextEncoder().encode(svgText(res.w, res.h, t.d)), 'image/svg+xml');
  };

  return (
    <div className="page">
      <ToolHead name={name} sub="Removes paper colour, shadows and specks from a photo of a drawing, then traces it into an SVG you can scale and edit." />
      <div className="work">
        <div className="card">
          <div className="spread mb10">
            <Seg label="View" value={view} onChange={setView} options={[['png', 'Clean image'], ['svg', 'SVG trace'], ['orig', 'Original']] as const} />
            {info && <span className="tag">{info}</span>}
          </div>
          <div className="skout" role="region" aria-label="Result">
            {!src && <p className="note">{busy === 'load' ? 'Reading the photo…' : 'Drop a photo of a sketch to see it cleaned here.'}</p>}
            {src && view === 'orig' && <img src={src.url} alt="Original photo" />}
            {src && view === 'png' && <canvas ref={canvas} role="img" aria-label="Clean line art" />}
            {src && view === 'svg' && res && (svg
              ? <svg viewBox={`0 0 ${res.w} ${res.h}`} role="img" aria-label="SVG trace"><rect width="100%" height="100%" fill="#fff" /><path fill="#111" fillRule="evenodd" d={svg.d} /></svg>
              : <p className="note">Tracing…</p>)}
          </div>
          {res && !inked && <Msg m={{ kind: 'warn', text: NO_LINES }} />}
        </div>
        <div className="card stack">
          <Dropzone accept="image/*" title={src ? src.file.name : 'Drop a sketch photo'} hint={src ? 'drop another to replace' : 'JPG or PNG'} onFiles={fs => { if (fs[0]) void load(fs[0]); }} />
          <div><label htmlFor="sks">Line sensitivity <span>{sens}</span></label><input type="range" id="sks" min={3} max={35} value={sens} onChange={e => setSens(+e.target.value)} /></div>
          <div><label htmlFor="skp">Remove specks smaller than <span>{speck}</span> px</label><input type="range" id="skp" min={0} max={80} value={speck} onChange={e => setSpeck(+e.target.value)} /></div>
          <div className="row">
            <button className="btn p" disabled={!res || !!busy} onClick={savePng}>Save PNG</button>
            <button className="btn" disabled={!res || !!busy} onClick={saveSvg}>Save SVG</button>
          </div>
          <button className="btn wide" disabled={!!busy} onClick={sample}>{busy === 'load' ? 'Loading…' : 'Try a sample sketch'}</button>
          <Msg m={msg} />
          <p className="note m0">Best results: even light, dark pen, paper filling the frame.</p>
        </div>
      </div>
    </div>
  );
}
