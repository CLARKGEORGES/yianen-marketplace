'use client';
import { LoginForm } from '@yianen/web';
import { useStorefrontUrl } from '@/lib/storefront-url';

export function SellerLogin() {
  const STOREFRONT = useStorefrontUrl();
  return (
    <LoginForm product="Portail vendeur" home="/"
      footer={<>Pas encore de compte ? <a className="font-semibold text-primary-700 underline" href={`${STOREFRONT}/inscription`}>Créez votre compte</a>, puis revenez ici déposer votre candidature.</>} />
  );
}
