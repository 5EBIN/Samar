import type { Metadata } from 'next';
import Article from '@/components/Article';
import { legalBySlug } from '@/lib/registry';

const doc = legalBySlug('terms');
if (!doc) throw new Error('content/legal/terms.mdx is missing');
export const metadata: Metadata = { title: doc.title, description: doc.description, alternates: { canonical: '/terms' } };

export default function Page() { return <Article doc={doc!} kind="legal" />; }
