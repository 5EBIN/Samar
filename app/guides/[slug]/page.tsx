import { alternatesFor } from '@/lib/site';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Article from '@/components/Article';
import { guideBySlug, guides } from '@/lib/registry';

type Params = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() { return guides.map(g => ({ slug: g.slug })); }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const g = guideBySlug((await params).slug);
  return g ? { title: g.title, description: g.description, alternates: alternatesFor(`/guides/${g.slug}`) } : {};
}

export default async function GuidePage({ params }: Params) {
  const g = guideBySlug((await params).slug);
  if (!g) notFound();
  return <Article doc={g} kind="guide" />;
}
