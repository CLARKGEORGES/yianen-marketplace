'use client';
import { LoginForm } from '@yianen/web';

const STOREFRONT = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? 'http://localhost:3000';

export function SellerLogin() {
  return (
    <LoginForm product="Portail vendeur" home="/"
      footer={<>Pas encore de compte ? <a className="font-semibold text-primary-700 underline" href={`${STOREFRONT}/inscription`}>Créez votre compte</a>, puis revenez ici déposer votre candidature.</>} />
  );
}
