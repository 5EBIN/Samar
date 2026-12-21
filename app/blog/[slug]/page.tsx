import { alternatesFor } from '@/lib/site';
import JsonLd from '@/components/JsonLd';
import { breadcrumbLd, social } from '@/lib/seo';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Article from '@/components/Article';
import { postBySlug, posts } from '@/lib/registry';

type Params = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() { return posts.map(p => ({ slug: p.slug })); }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = postBySlug((await params).slug);
  return p ? { title: p.title, description: p.description, alternates: alternatesFor(`/blog/${p.slug}`), ...social(`/blog/${p.slug}`, p.title, p.description) } : {};
}

export default async function PostPage({ params }: Params) {
  const p = postBySlug((await params).slug);
  if (!p) notFound();
  return (
    <>
      <Article doc={p} kind="post" />
      <JsonLd data={breadcrumbLd([{ name: 'Tools', path: '/' }, { name: 'Blog', path: '/blog' }, { name: p.title, path: `/blog/${p.slug}` }])} />
    </>
  );
}
