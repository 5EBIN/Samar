import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { routes, toolById } from '@/lib/registry';

const FOOT_TOOLS = ['pdfcompress', 'imgkb', 'ats'];

export default async function Footer() {
  const t = await getTranslations('Footer');
  return (
    <footer className="sfoot">
      <div><span className="brand">Local<b>kit</b></span><p>{t('tagline')}</p></div>
      <nav aria-label={t('tools')}><b>{t('tools')}</b><Link href="/">All tools</Link>{FOOT_TOOLS.map(id => <Link key={id} href={routes[id] ?? '/'}>{toolById(id)?.name}</Link>)}</nav>
      <nav aria-label={t('learn')}><b>{t('learn')}</b><Link href="/guides">Guides and how-tos</Link><Link href="/blog">Blog</Link><Link href="/blog/changelog-december-2026">{t('changelog')}</Link></nav>
      <nav aria-label={t('legal')}><b>{t('legal')}</b><Link href="/privacy">{t('privacy')}</Link><Link href="/terms">{t('terms')}</Link><Link href="/licenses">{t('licenses')}</Link><Link href="/settings">{t('settings')}</Link></nav>
    </footer>
  );
}
