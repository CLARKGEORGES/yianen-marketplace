import type { Metadata } from 'next';
import { TrackingForm } from './tracking-form';

export const metadata: Metadata = { title: 'Suivre un colis', description: 'Suivez votre colis YIANEN avec son numéro de suivi.', alternates: { canonical: '/suivi' } };
export default function Page() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-2xl font-bold text-primary-900">Suivre un colis</h1>
      <p className="text-ink-soft">Le numéro de suivi commence par « YN » ; il figure dans votre commande.</p>
      <TrackingForm />
    </div>
  );
}
