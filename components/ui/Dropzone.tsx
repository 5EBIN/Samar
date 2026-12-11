'use client';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export default function Dropzone({ accept, multiple, title, hint, onFiles, preview }: { accept: string; multiple?: boolean; title: string; hint: string; onFiles(files: File[]): void; preview?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const open = () => input.current?.click();
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  return (
    <div className={over ? 'drop over' : 'drop'} role="button" tabIndex={0} onClick={e => { if (e.target !== input.current) open(); }} onKeyDown={key}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); e.stopPropagation(); setOver(false); const fs = [...e.dataTransfer.files]; if (fs.length) onFiles(fs); }}>
      {preview ? <div>{preview}<p className="sub dz-hint">{title} · {hint}</p></div> : <div><b>{title}</b><p className="sub dz-hint">{hint}</p></div>}
      <input ref={input} type="file" multiple={multiple} accept={accept} hidden
        onChange={e => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) onFiles(fs); }} />
    </div>
  );
}
