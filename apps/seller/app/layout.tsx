import type { Metadata } from 'next';
import './globals.css';
import { Providers } from './providers';

// Espace authentifié : rendu à la demande (aucune donnée au moment du build).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'YIANEN Vendeur', template: '%s · YIANEN Vendeur' },
  description: 'Portail vendeur — YIANEN MARKETPLACE, Côte d’Ivoire.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr-CI">
      <body>
        <Providers storefrontUrl={process.env.STOREFRONT_URL ?? 'http://localhost:3000'}>{children}</Providers>
      </body>
    </html>
  );
}
