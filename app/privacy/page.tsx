import { alternatesFor } from '@/lib/site';
import { social } from '@/lib/seo';
import type { Metadata } from 'next';
import Article from '@/components/Article';
import { legalBySlug } from '@/lib/registry';

const doc = legalBySlug('privacy');
if (!doc) throw new Error('content/legal/privacy.mdx is missing');
export const metadata: Metadata = { title: doc.title, description: doc.description, alternates: alternatesFor('/privacy'), ...social('/privacy', doc.title, doc.description) };

export default function Page() { return <Article doc={doc!} kind="legal" />; }
