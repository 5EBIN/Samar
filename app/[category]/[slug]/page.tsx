import { alternatesFor } from '@/lib/site';
// One static page per tool, generated from manifest/tools.json. Ported tools render their own UI; the rest run through the legacy bridge.
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import LegacyTool from '@/legacy/LegacyTool';
import PortedTool from '@/tools/ported';
import { PORTED_IDS } from '@/tools/ported-ids';
import Footer from '@/components/Footer';
import OfflineStatus from '@/components/OfflineStatus';
import { GuideCard } from '@/components/Cards';
import { guidesForTool, toolByRoute, tools } from '@/lib/registry';

type Params = { params: Promise<{ category: string; slug: string }> };

export const dynamicParams = false;
export function generateStaticParams() {
  return tools.map(t => ({ category: t.categorySlug, slug: t.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { category, slug } = await params;
  const t = toolByRoute(category, slug);
  if (!t) return {};
  return { title: { absolute: `${t.name}: free, no upload | Localkit` }, description: t.description, alternates: alternatesFor(t.route) };
}

export default async function ToolPage({ params }: Params) {
  const { category, slug } = await params;
  const t = toolByRoute(category, slug);
  if (!t) notFound();
  const gs = guidesForTool(t.id);
  return (
    <>
      {PORTED_IDS.includes(t.id) || !t.legacyId ? <PortedTool id={t.id} name={t.name} /> : <LegacyTool id={t.legacyId} name={t.name} description={t.description} />}
      <div className="page lk-after">
        <OfflineStatus needsEngine={t.engines.length > 0} />
        {gs.length ? (
          <section className="sec"><h2>Guides for this tool</h2>
            <div className="cards gcards">{gs.map(g => <GuideCard key={g.slug} g={g} href={`/guides/${g.slug}`} />)}</div></section>
        ) : null}
        <Footer />
      </div>
    </>
  );
}
