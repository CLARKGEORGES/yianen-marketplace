import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: 'Créer un compte', robots: { index: false, follow: true } };
export default function Page() {
  return <Suspense><RegisterForm /></Suspense>;
}
