'use client';
import { kb } from '@/core/format';

export default function FileList({ files, reorder, onChange }: { files: File[]; reorder?: boolean; onChange(files: File[]): void }) {
  const move = (i: number, d: number) => { const n = [...files]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; onChange(n); };
  return (
    <div className="files">{files.map((f, i) => (
      <div className="fl" key={i + f.name}>
        <span>{i + 1}. {f.name}</span><em>{kb(f.size)}</em>
        <span className="row fl-actions">
          {reorder ? <>
            <button className="btn sm" aria-label="Move up" disabled={!i} onClick={() => move(i, -1)}>↑</button>
            <button className="btn sm" aria-label="Move down" disabled={i === files.length - 1} onClick={() => move(i, 1)}>↓</button>
          </> : null}
          <button className="btn sm" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>✕</button>
        </span>
      </div>
    ))}</div>
  );
}
