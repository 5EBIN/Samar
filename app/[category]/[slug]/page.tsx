import { alternatesFor } from '@/lib/site';
import JsonLd from '@/components/JsonLd';
import { breadcrumbLd, social, webAppLd } from '@/lib/seo';
// One static page per tool, generated from manifest/tools.json. Every tool renders its own React UI.
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import PortedTool from '@/tools/ported';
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
  const title = `${t.name}: free, no upload | Samar`;
  return { title: { absolute: title }, description: t.description, alternates: alternatesFor(t.route), ...social(t.route, title, t.description) };
}

export default async function ToolPage({ params }: Params) {
  const { category, slug } = await params;
  const t = toolByRoute(category, slug);
  if (!t) notFound();
  const gs = guidesForTool(t.id);
  return (
    <>
      <PortedTool id={t.id} name={t.name} />
      <div className="page lk-after">
        <OfflineStatus needsEngine={t.engines.length > 0} />
        {gs.length ? (
          <section className="sec"><h2>Guides for this tool</h2>
            <div className="cards gcards">{gs.map(g => <GuideCard key={g.slug} g={g} href={`/guides/${g.slug}`} />)}</div></section>
        ) : null}
        <Footer />
        <JsonLd data={[webAppLd(t), breadcrumbLd([{ name: 'Tools', path: '/' }, { name: t.name, path: t.route }])]} />
      </div>
    </>
  );
}
