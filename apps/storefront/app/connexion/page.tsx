import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Connexion', robots: { index: false, follow: true } };
export default function Page() {
  return <Suspense><LoginForm /></Suspense>;
}
