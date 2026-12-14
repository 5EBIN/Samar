'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { paintBox, type Box, type BoxMode } from '@/engines/canvas';
import { blurimg, MODES, rectOf, SAMPLE_BOXES } from './tool';

/** The preview canvas is at most this wide or tall; boxes are kept in image pixels and saved at full size. */
const VIEW_MAX = 2400;

export default function BlurImage({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [mode, setMode] = useState<BoxMode>('black');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);
  const [num, setNum] = useState({ x: 0, y: 0, w: 200, h: 100 });
  const cv = useRef<HTMLCanvasElement>(null), bmp = useRef<ImageBitmap | null>(null), drag = useRef<[number, number] | null>(null), seq = useRef(0);
  const [ver, setVer] = useState(0);

  /** Draws the image and every box at preview scale; while dragging, the box being drawn too. */
  const paint = useCallback((draft?: Box) => {
    const c = cv.current, b = bmp.current;
    if (!c || !b) return;
    const x = c.getContext('2d')!, k = c.width / b.width;
    x.drawImage(b, 0, 0, c.width, c.height);
    for (const [bx, by, bw, bh, m] of draft ? [...boxes, draft] : boxes) paintBox(x, [bx * k, by * k, bw * k, bh * k, m]);
  }, [boxes]);
  useEffect(() => { paint(); }, [paint, ver]);
  useEffect(() => () => bmp.current?.close(), []);

  const onImage = async (i: LoadedImage) => {
    const my = ++seq.current;
    setMsg(null);
    try {
      const b = await createImageBitmap(i.file);
      if (my !== seq.current) { b.close(); return; }
      bmp.current?.close(); bmp.current = b;
      const k = Math.min(1, VIEW_MAX / Math.max(b.width, b.height));
      if (cv.current) { cv.current.width = Math.round(b.width * k); cv.current.height = Math.round(b.height * k); }
      setImg(i); setBoxes(i.sample ? SAMPLE_BOXES : []); setVer(v => v + 1);
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect(), b = bmp.current!;
    return [(e.clientX - r.left) * b.width / r.width, (e.clientY - r.top) * b.height / r.height];
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!bmp.current || busy) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = at(e); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { if (drag.current) paint([...rectOf(drag.current, at(e)), mode]); };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = drag.current;
    if (!st) return;
    drag.current = null;
    const r = rectOf(st, at(e));
    if (r[2] >= 4 && r[3] >= 4) setBoxes([...boxes, [...r, mode]]); else paint();
  };
  const addByNumbers = () => { if (num.w >= 2 && num.h >= 2) setBoxes([...boxes, [num.x, num.y, num.w, num.h, mode]]); };

  const save = async (format: 'png' | 'jpeg') => {
    if (!img || !boxes.length) return;
    setBusy(true); setMsg(null);
    try {
      const r = await runTool(blurimg, [img.file], { boxes, format });
      const f = r.files[0]!;
      saveFile(f.name, f.bytes, f.type);
      setMsg({ kind: r.kind ?? 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); } finally { setBusy(false); }
  };
  const field = (k: keyof typeof num, label: string) => (
    <div><label htmlFor={`bi${k}`}>{label}</label><input id={`bi${k}`} className="field" type="number" min={0} value={num[k]} onChange={e => setNum({ ...num, [k]: Math.max(0, +e.target.value || 0) })} /></div>
  );

  return (
    <div className="page">
      <ToolHead name={name} sub="Drag over faces, names, numbers or addresses. Use solid boxes for text: pixelated text can sometimes be reconstructed." />
      <div className="work">
        <div className="card">
          {/* Holds the sample's place (1200×760) until it is drawn after the page starts, so nothing moves (vitals gate, 12-14). */}
          {!img && <div className="bic bicwait" aria-hidden="true" />}
          <canvas ref={cv} className="bic" aria-label="Image to redact: drag to add a box" hidden={!img}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; paint(); }} />
          <p className="note mt8">Drag to add a box. The saved copy also drops all photo metadata.</p>
        </div>
        <div className="card stack">
          <ImageInput sample="shot" compact onImage={i => void onImage(i)} />
          <div><span className="lbl">Box style</span><Seg label="Box style" value={mode} options={MODES} onChange={setMode} /></div>
          <details>
            <summary>Add a box by position</summary>
            <div className="g4 mt8">{field('x', 'Left')}{field('y', 'Top')}{field('w', 'Width')}{field('h', 'Height')}</div>
            <button className="btn mt8" disabled={!img} onClick={addByNumbers}>Add box</button>
          </details>
          <div className="row">
            <button className="btn" disabled={!boxes.length} onClick={() => setBoxes(boxes.slice(0, -1))}>Undo</button>
            <button className="btn" disabled={!boxes.length} onClick={() => setBoxes([])}>Clear</button>
          </div>
          <div className="row">
            <button className="btn p" disabled={!boxes.length || busy} onClick={() => void save('png')}>Save PNG</button>
            <button className="btn" disabled={!boxes.length || busy} onClick={() => void save('jpeg')}>Save JPEG</button>
          </div>
          <div className="stats"><div className="stat"><span>Boxes</span><b>{boxes.length}</b></div></div>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
