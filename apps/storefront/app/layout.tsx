import type { Metadata, Viewport } from 'next';
import { SiteFooter } from '@yianen/ui';
import { Header } from '@/components/header';
import { apiGet, siteUrl } from '@/lib/server-api';
import type { CategoryNode } from '@/lib/types';
import './globals.css';
import { Providers } from './providers';

// Rendu à la demande : le menu des catégories vient de l'API (cache de données 5 min), jamais figé à la construction
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'YIANEN MARKETPLACE — achetez auprès de vendeurs vérifiés en Côte d’Ivoire', template: '%s · YIANEN MARKETPLACE' },
  description: 'Marketplace ivoirienne : des milliers de produits de vendeurs vérifiés, contrôlés par YIANEN et livrés chez vous. Paiement à la livraison.',
  openGraph: { siteName: 'YIANEN MARKETPLACE', locale: 'fr_CI', type: 'website' },
  alternates: { canonical: '/' },
};
export const viewport: Viewport = { themeColor: '#0b3d2e', width: 'device-width', initialScale: 1 };

async function navCategories() {
  try {
    const tree = (await apiGet<CategoryNode[]>('/public/categories', 300)) ?? [];
    return tree.map((c) => ({ id: c.id, name: c.name, href: `/c/${c.slug}`, children: c.children.map((s) => ({ id: s.id, name: s.name, href: `/c/${s.slug}` })) }));
  } catch {
    return []; // API momentanément indisponible : l'en-tête reste utilisable sans le menu
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const categories = await navCategories();
  return (
    <html lang="fr-CI">
      <body className="flex min-h-screen flex-col bg-canvas text-ink">
        <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">Aller au contenu</a>
        <Providers>
          <Header categories={categories} announcement="Livraison partout où YIANEN est présent · Paiement à la livraison" />
          <main id="contenu" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
          <SiteFooter
            columns={[
              { title: 'Acheter', links: [{ label: 'Rechercher un produit', href: '/recherche' }, { label: 'Mon panier', href: '/panier' }, { label: 'Suivre un colis', href: '/suivi' }] },
              { title: 'Mon compte', links: [{ label: 'Mes commandes', href: '/compte/commandes' }, { label: 'Mes adresses', href: '/compte/adresses' }, { label: 'Mon profil', href: '/compte' }] },
            ]}
            contact={{ phone: process.env.SUPPORT_PHONE ?? '', email: process.env.SUPPORT_EMAIL ?? '', hours: process.env.SUPPORT_HOURS ?? '' }}
          />
        </Providers>
      </body>
    </html>
  );
}
