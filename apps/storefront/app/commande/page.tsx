import type { Metadata } from 'next';
import { RequireAuth } from '@/components/require-auth';
import { Checkout } from './checkout';

export const metadata: Metadata = { title: 'Finaliser ma commande', robots: { index: false, follow: false } };
export default function Page() {
  return <RequireAuth><Checkout /></RequireAuth>;
}
