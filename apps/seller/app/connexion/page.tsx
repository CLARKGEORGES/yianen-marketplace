import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SellerLogin } from './seller-login';

export const metadata: Metadata = { title: 'Connexion' };

export default function Page() {
  return <Suspense><SellerLogin /></Suspense>;
}
