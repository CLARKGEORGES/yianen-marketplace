import type { MetadataRoute } from 'next';
import { apiGet, siteUrl } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

/**
 * Production : espaces privés et pages de recherche exclus, plans du site listés (un fichier par tranche de 5 000 produits).
 * Hors production (préproduction, recette) : rien n'est indexé.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  if (process.env.APP_ENV !== 'PRODUCTION') return { rules: [{ userAgent: '*', disallow: '/' }] };
  const first = await apiGet<{ pages: number }>('/public/sitemap?type=products&page=1', 3600).catch(() => null);
  const files = (first?.pages ?? 1) + 1;
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/compte', '/commande', '/panier', '/connexion', '/inscription', '/mot-de-passe', '/recherche', '/suivi/', '/etat', '/v1/'] }],
    sitemap: Array.from({ length: files }, (_, i) => `${siteUrl()}/sitemap/${i}.xml`),
  };
}
