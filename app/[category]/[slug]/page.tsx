import { alternatesFor } from '@/lib/site';
// One static page per tool, generated from manifest/tools.json. The tool itself runs through the legacy bridge.
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import LegacyTool from '@/legacy/LegacyTool';
import Footer from '@/components/Footer';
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
      <LegacyTool id={t.legacyId} name={t.name} description={t.description} />
      <div className="page lk-after">
        {gs.length ? (
          <section className="sec"><h2>Guides for this tool</h2>
            <div className="cards gcards">{gs.map(g => <GuideCard key={g.slug} g={g} href={`/guides/${g.slug}`} />)}</div></section>
        ) : null}
        <Footer />
      </div>
    </>
  );
}
