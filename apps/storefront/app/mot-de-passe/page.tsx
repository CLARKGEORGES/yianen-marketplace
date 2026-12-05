import type { Metadata } from 'next';
import { ResetForm } from './reset-form';

export const metadata: Metadata = { title: 'Mot de passe oublié', robots: { index: false, follow: true } };
export default function Page() {
  return <ResetForm />;
}
