'use client';
// Settings: storage used, whether the browser keeps it, the downloaded models, and "Clear downloaded models".
import { useCallback, useEffect, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import { cachedModels, clearModels } from '@/core/model-store';
import { mb } from '@/lib/bytes';

type Info = { usage?: number; quota?: number; persisted: boolean; models: { path: string; bytes: number }[] };

export default function StorageSettings() {
  const [info, setInfo] = useState<Info | null>(null);
  const [m, setM] = useState<MsgState>(null);
  const load = useCallback(async () => {
    const est = await navigator.storage?.estimate?.().catch(() => undefined);
    const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
    setInfo({ usage: est?.usage, quota: est?.quota, persisted, models: await cachedModels().catch(() => []) });
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!info) return <p className="note">Reading storage…</p>;
  const modelBytes = info.models.reduce((n, x) => n + x.bytes, 0);
  return (
    <>
      <dl className="kv" data-storage>
        <dt>Storage used by Localkit</dt><dd>{info.usage === undefined ? 'Not reported by this browser' : `${mb(info.usage)}${info.quota ? ` of ${mb(info.quota)} available` : ''}`}</dd>
        <dt>Kept when space runs low</dt><dd>{info.persisted ? 'Yes' : 'No, the browser may clear it'}</dd>
        <dt>Downloaded models</dt><dd>{info.models.length ? `${info.models.length} files, ${mb(modelBytes)}` : 'None'}</dd>
      </dl>
      {info.models.length ? <ul className="rules mt14">{info.models.map(x => <li key={x.path}><span className="mono">{x.path.replace(/^\/models\/v1\//, '')}</span> <em className="tag">{mb(x.bytes)}</em></li>)}</ul> : null}
      <button className="btn sm mt14" type="button" disabled={!info.models.length}
        onClick={async () => { await clearModels(); setM({ kind: 'ok', text: 'Downloaded models cleared. Tools that need one will download it again on next use.' }); await load(); }}>
        Clear downloaded models
      </button>
      <Msg m={m} />
    </>
  );
}
