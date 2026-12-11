'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import { kb } from '@/core/format';
import { takeHandFile } from '@/core/handoff';
import { accepts } from '@/tools/types';

export type PreviewSpec = { sub: string; accept: string[]; drop: string; engine: string; example: ReactNode; exampleNote: string };

/**
 * A tool whose engine is not in the site yet (HANDOFF §15: heavy models come in Phase 4). The demo's previewTool:
 * the page explains what will run on the device and shows an example. A dropped file is only named; nothing reads it.
 */
export default function PreviewTool({ name, spec }: { name: string; spec: PreviewSpec }) {
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [wrong, setWrong] = useState(false);
  const pick = (f: File) => { const ok = accepts(spec.accept, f); setWrong(!ok); setFile(ok ? { name: f.name, size: f.size } : null); };
  useEffect(() => { const f = takeHandFile(spec.accept); if (f) pick(f); }, []);
  return (
    <div className="page">
      <div className="ph"><div><h1>{name}</h1><p className="sub">{spec.sub}</p></div><span className="pill warn">Preview</span></div>
      <div className="work">
        <div className="card">
          <Dropzone accept={spec.accept.join(',')} title={file ? file.name : spec.drop} hint={file ? `${kb(file.size)} · this tool is a preview, so the file is not read.` : 'Choose a file to see how the flow works.'} onFiles={fs => pick(fs[0]!)} />
          {wrong && <div className="msg warn mt8">That file type is not one this tool will read.</div>}
          <div className="preview mt12"><b>Engine:</b> {spec.engine}. This tool is a preview: its engine is not part of the site yet, so nothing happens to your file. When it ships, the model downloads once, is cached, and runs on this device.</div>
        </div>
        <div className="card">
          <h3>Example output</h3>
          {spec.example}
          <p className="note">{spec.exampleNote}</p>
        </div>
      </div>
    </div>
  );
}
