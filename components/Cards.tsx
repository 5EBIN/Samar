import Link from 'next/link';
import type { Guide, Post, Tool } from '@/lib/registry';
import { fmtDate } from '@/lib/registry';

export function ToolCard({ t }: { t: Tool }) {
  return <Link className="tc" href={t.route}><b>{t.name}{t.preview ? <span className="pill warn">Preview</span> : null}</b><span>{t.description}</span></Link>;
}
export function FeatureCard({ t }: { t: Tool }) {
  return <Link className="feat" href={t.route}><span className="gtype">{t.category !== 'Featured' ? t.category : t.id === 'rag' ? 'Search and AI' : 'Design'}</span><b>{t.name}</b><span>{t.description}</span></Link>;
}
export function GuideCard({ g, href }: { g: Guide | Post; href: string }) {
  return (
    <Link className="tc gcard" href={href}>
      <span className="gtype">{g.type} · {g.pillar}</span><b>{g.title}</b><span>{g.description}</span>
      <span className="gmeta">{g.mins} min read · Updated {fmtDate(g.updated)}</span>
    </Link>
  );
}
