import type { Metadata } from 'next';
import Footer from '@/components/Footer';
import StorageSettings from '@/components/StorageSettings';

export const metadata: Metadata = { title: 'Offline and storage', description: 'How much space Localkit uses on this device, and clearing downloaded models.', robots: { index: false, follow: true } };

export default function SettingsPage() {
  return (
    <main className="page">
      <section className="sec">
        <h1>Offline and storage</h1>
        <p>Localkit keeps pages, engines and models on this device so tools work offline. Nothing here is uploaded.</p>
        <StorageSettings />
      </section>
      <Footer />
    </main>
  );
}
