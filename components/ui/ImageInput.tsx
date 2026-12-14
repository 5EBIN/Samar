'use client';
// The demo's imgTool shell: a drop zone that shows the chosen image, loads the sample image when nothing was handed over.
import { useEffect, useRef, useState } from 'react';
import Dropzone from './Dropzone';
import { runEngine } from '@/core/engine-client';
import { errorText } from '@/core/run';
import { kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { latestOnly } from '@/core/latest';
import SampleArt from './SampleArt';

export type LoadedImage = { file: File; width: number; height: number; sample?: boolean };

/** sample picks the picture loaded when nothing was handed over; compact leaves out the preview (for tools that draw the image themselves). */
export default function ImageInput({ onImage, sample: which = 'image', compact = false }: { onImage(img: LoadedImage): void; sample?: 'image' | 'shot'; compact?: boolean }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [url, setUrl] = useState('');
  const [sample, setSample] = useState(false);
  const [err, setErr] = useState('');
  const cb = useRef(onImage); cb.current = onImage;
  // The sample loads by itself on open; a file dropped before it arrives must not be replaced by it.
  const latest = useRef(latestOnly()).current;

  const load = async (f: File, isSample = false, ticket = latest.next()) => {
    setErr('');
    try {
      const s = await runEngine('canvas', { op: 'size', image: await f.arrayBuffer() });
      if (!latest.isLatest(ticket)) return;
      const li = { file: f, width: s.width, height: s.height, sample: isSample };
      setImg(li); setSample(isSample);
      setUrl(old => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(f); });
      cb.current(li);
    } catch (e) { if (latest.isLatest(ticket)) setErr(errorText(e)); }
  };
  useEffect(() => {
    const f = takeHandFile(['image/']);
    if (f) { void load(f); return; }
    const ticket = latest.next();
    void runEngine('canvas', { op: which === 'shot' ? 'sampleShot' : 'sampleImage' })
      .then(r => { if (latest.isLatest(ticket)) void load(new File([r.bytes! as BlobPart], which === 'shot' ? 'screenshot-sample.png' : 'sample.png', { type: 'image/png' }), true, ticket); })
      .catch(e => { if (latest.isLatest(ticket)) setErr(errorText(e)); });
  }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  // The sample picture is on screen from the first paint (drawn as SVG); the PNG the tool works on arrives a moment later.
  const art = which === 'image' && !compact;
  const waiting = !img && art && !err;
  return (
    <div className="card">
      {img
        ? <Dropzone accept="image/*" title={img.file.name} hint={`${img.width}×${img.height} · ${kb(img.file.size)}`} onFiles={fs => void load(fs[0]!)} preview={compact ? null : sample && art ? <SampleArt label={`Preview of ${img.file.name}`} /> : url ? <img src={url} alt={`Preview of ${img.file.name}`} /> : null} />
        : waiting
          ? <Dropzone accept="image/*" title="sample.png" hint="1400×900" onFiles={fs => void load(fs[0]!)} preview={<SampleArt label="Preview of sample.png" />} />
          : <Dropzone accept="image/*" title="Drop an image" hint="JPG, PNG, WebP or GIF" onFiles={fs => void load(fs[0]!)} />}
      {err && <div className="msg err" role="alert">{err}</div>}
      <p className="note mt8">{img ? (sample ? 'Sample image. Drop your own to replace it.' : 'Drop another image to replace it.') : waiting ? 'Sample image. Drop your own to replace it.' : '\u00a0'}</p>
    </div>
  );
}
