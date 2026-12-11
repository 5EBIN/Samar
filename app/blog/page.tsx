import { alternatesFor } from '@/lib/site';
import type { Metadata } from 'next';
import Link from 'next/link';
import Footer from '@/components/Footer';
import { GuideCard } from '@/components/Cards';
import { posts } from '@/lib/registry';

export const metadata: Metadata = {
  title: 'Blog',
  description: 'News, benchmarks and changelogs from Localkit, the free tools that never upload your files.',
  alternates: alternatesFor('/blog'),
};

export default function BlogHub() {
  return (
    <div className="page">
      <nav className="bc" aria-label="Breadcrumb"><Link href="/">Tools</Link> › <span>Blog</span></nav>
      <h1>Blog</h1>
      <p className="sub">{posts.length} posts: what changed, what we measured, and why the tools work the way they do.</p>
      <div className="cards gcards" style={{ marginTop: 14 }}>{posts.map(p => <GuideCard key={p.slug} g={p} href={`/blog/${p.slug}`} />)}</div>
      <Footer />
    </div>
  );
}
