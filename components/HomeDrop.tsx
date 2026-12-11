'use client';
// Home drop-zone: drop any file and pick a tool to open it in. The file is handed over in memory, never uploaded.
import Link from 'next/link';
import { useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import { putHand } from '@/core/handoff';
import { suggestFor } from '@/lib/suggest';

type T = { id: string; name: string; route: string };
const kb = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

export default function HomeDrop({ tools }: { tools: T[] }) {
  const [file, setFile] = useState<File | null>(null);
  const byId = new Map(tools.map(t => [t.id, t]));
  const ids = file ? suggestFor(file.type, file.name, new Set(byId.keys())) : [];
  return (
    <Dropzone accept="*" title={file ? file.name : 'Drop any file'} hint="PDF, image, Excel, CSV, JSON, EPW or text. We suggest the right tools; nothing leaves this tab."
      onFiles={fs => { setFile(fs[0]!); putHand({ file: fs[0]! }); }}
      preview={file ? (
        <div onClick={e => e.stopPropagation()}>
          <b>{file.name}</b> <em className="tag">{kb(file.size)}</em>
          <p className="sub">Open it in:</p>
          <nav className="chips" aria-label="Tools for this file">{ids.map(id => <Link key={id} className="chip" href={byId.get(id)!.route}>{byId.get(id)!.name}</Link>)}</nav>
        </div>
      ) : undefined} />
  );
}
