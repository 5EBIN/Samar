import { alternatesFor } from '@/lib/site';
import JsonLd from '@/components/JsonLd';
import { breadcrumbLd, social } from '@/lib/seo';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Article from '@/components/Article';
import { guideBySlug, guides } from '@/lib/registry';

type Params = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() { return guides.map(g => ({ slug: g.slug })); }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const g = guideBySlug((await params).slug);
  return g ? { title: g.title, description: g.description, alternates: alternatesFor(`/guides/${g.slug}`), ...social(`/guides/${g.slug}`, g.title, g.description) } : {};
}

export default async function GuidePage({ params }: Params) {
  const g = guideBySlug((await params).slug);
  if (!g) notFound();
  return (
    <>
      <Article doc={g} kind="guide" />
      <JsonLd data={breadcrumbLd([{ name: 'Tools', path: '/' }, { name: 'Guides', path: '/guides' }, { name: g.title, path: `/guides/${g.slug}` }])} />
    </>
  );
}
