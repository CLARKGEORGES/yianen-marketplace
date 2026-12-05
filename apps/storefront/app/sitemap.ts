import type { MetadataRoute } from 'next';
import { apiGet, siteUrl } from '@/lib/server-api';

// Rendu à la demande (jamais pendant la construction de l'image : l'API n'y est pas joignable) ; données mises en cache 1 h
export const dynamic = 'force-dynamic';
type Page = { total: number; pages: number; entries: { path: string; lastModified: string }[] };

/** Plan du site : pages fixes, catégories, boutiques, produits (5 000 par fichier). */
export async function generateSitemaps() {
  const first = await apiGet<Page>('/public/sitemap?type=products&page=1', 3600).catch(() => null);
  return Array.from({ length: (first?.pages ?? 1) + 1 }, (_, id) => ({ id }));
}

export default async function sitemap({ id }: { id: Promise<number> | number }): Promise<MetadataRoute.Sitemap> {
  const n = Number(await id);
  const base = siteUrl();
  if (n === 0) {
    const [cats, stores] = await Promise.all([apiGet<Page>('/public/sitemap?type=categories', 3600), apiGet<Page>('/public/sitemap?type=stores', 3600)]);
    return [
      { url: `${base}/`, changeFrequency: 'daily', priority: 1 },
      { url: `${base}/suivi`, changeFrequency: 'yearly', priority: 0.2 },
      ...(cats?.entries ?? []).map((e) => ({ url: `${base}${e.path}`, lastModified: e.lastModified, changeFrequency: 'daily' as const, priority: 0.8 })),
      ...(stores?.entries ?? []).map((e) => ({ url: `${base}${e.path}`, lastModified: e.lastModified, changeFrequency: 'weekly' as const, priority: 0.6 })),
    ];
  }
  const page = await apiGet<Page>(`/public/sitemap?type=products&page=${n}`, 3600);
  return (page?.entries ?? []).map((e) => ({ url: `${base}${e.path}`, lastModified: e.lastModified, changeFrequency: 'weekly' as const, priority: 0.7 }));
}
