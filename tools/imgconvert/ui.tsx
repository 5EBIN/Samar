'use client';
import { useEffect, useRef, useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import type { OutFile } from '../types';
import { change, FORMATS, imgconvert, smallest } from './tool';

export default function ImageConverter({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [quality, setQuality] = useState(85);
  // The results keep the image and quality they were made from: Save is offered only for results that match what is
  // on screen, not for the ones before a change that is still being worked out.
  const [out, setOut] = useState<{ files: OutFile[]; img: LoadedImage; quality: number } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  // Re-encodes shortly after the slider stops, as the demo did; only the latest result is shown.
  useEffect(() => {
    if (!img) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      try { const r = await runTool(imgconvert, [img.file], { quality }); if (n === seq.current) { setOut({ files: r.files, img, quality }); setMsg(null); } }
      catch (e) { if (n === seq.current) { setOut(null); setMsg({ kind: 'err', text: errorText(e) }); } }
    }, 180);
    return () => clearTimeout(t);
  }, [img, quality]);
  const best = out ? smallest(out.files) : null;
  const ready = !!out && out.img === img && out.quality === quality;

  return (
    <div className="page">
      <ToolHead name={name} sub="Every format is encoded at once so you can pick the smallest that fits." />
      <div className="work">
        <ImageInput onImage={setImg} />
        <div className="card stack">
          <div><label htmlFor="vq">Quality {quality}%</label><input type="range" id="vq" min={30} max={100} value={quality} onChange={e => setQuality(+e.target.value)} /></div>
          <div className="scroll">
            <table>
              <thead><tr><th>Format</th><th>Size</th><th>vs original</th><th><span className="vh">Save</span></th></tr></thead>
              <tbody>{out && out.files.map(f => {
                const F = FORMATS.find(x => x.type === f.type)!, p = change(f.bytes.length, out.img.file.size);
                return (
                  <tr key={f.type}>
                    <td><b>{F.name}</b>{f.type === best && <> <span className="pill ok">Smallest</span></>}</td>
                    <td className="mono">{kb(f.bytes.length)}</td>
                    <td className={p < 0 ? 'mono okc' : 'mono badc'}>{p > 0 ? '+' : ''}{p}%</td>
                    <td><button className="btn sm" aria-label={`Save as ${F.name}`} disabled={!ready} onClick={() => ready && saveFile(f.name, f.bytes, f.type)}>Save</button></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <p className="note m0">JPEG has no transparency, so transparent areas become white. PNG is lossless and ignores the quality; it is repacked to be as small as it can be. AVIF is made for images up to 4 megapixels when your browser cannot write it itself, because it takes long.</p>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
