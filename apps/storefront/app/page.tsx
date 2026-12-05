import Link from 'next/link';
import { HeroBanner } from '@yianen/ui';
import { JsonLd } from '@/components/json-ld';
import { ProductStrip } from '@/components/quick-add';
import { apiGet, ApiUnavailable, siteUrl } from '@/lib/server-api';
import type { CategoryNode, SearchResult } from '@/lib/types';

// Page rendue à chaque requête ; les appels à l'API sont mis en cache 2 min (cache de données Next.js)
export const dynamic = 'force-dynamic';

async function safe<T>(p: Promise<T | null>): Promise<T | null> {
  try { return await p; } catch (e) { if (e instanceof ApiUnavailable) return null; throw e; }
}

export default async function Home() {
  const [categories, newest, deals] = await Promise.all([
    safe(apiGet<CategoryNode[]>('/public/categories', 300)),
    safe(apiGet<SearchResult>('/public/products?sort=newest&inStock=true&perPage=10', 120)),
    safe(apiGet<SearchResult>('/public/products?onSale=true&inStock=true&sort=best_sellers&perPage=10', 120)),
  ]);
  return (
    <div className="flex flex-col gap-10">
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'WebSite', name: 'YIANEN MARKETPLACE', url: siteUrl(),
        potentialAction: { '@type': 'SearchAction', target: `${siteUrl()}/recherche?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
      }} />
      <h1 className="sr-only">YIANEN MARKETPLACE, la marketplace des vendeurs de Côte d’Ivoire</h1>
      <HeroBanner slides={[
        { id: 'controle', eyebrow: 'Achetez en confiance', title: 'Chaque colis est contrôlé par YIANEN avant de vous être livré', subtitle: 'Des vendeurs vérifiés, une livraison organisée par nos équipes.', ctaLabel: 'Découvrir les produits', ctaHref: '/recherche', tone: 'primary' },
        { id: 'cod', eyebrow: 'Paiement à la livraison', title: 'Vous payez à la réception de votre commande', subtitle: 'Dans les zones où ce service est proposé.', ctaLabel: 'Voir les nouveautés', ctaHref: '/recherche?sort=newest', tone: 'accent' },
      ]} />
      {categories?.length ? (
        <section aria-labelledby="h-cat" className="flex flex-col gap-4">
          <h2 id="h-cat" className="text-xl font-bold text-primary-900">Catégories</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {categories.map((c) => (
              <li key={c.id}><Link href={`/c/${c.slug}`} className="flex h-20 items-center justify-center rounded-xl border border-line bg-surface p-3 text-center text-sm font-semibold hover:border-primary-500 hover:text-primary-700">{c.name}</Link></li>
            ))}
          </ul>
        </section>
      ) : null}
      {deals?.data.length ? (
        <section aria-labelledby="h-deals" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between"><h2 id="h-deals" className="text-xl font-bold text-primary-900">Bonnes affaires</h2><Link href="/recherche?onSale=true" className="text-sm font-semibold text-primary-700 hover:underline">Tout voir</Link></div>
          <ProductStrip hits={deals.data} />
        </section>
      ) : null}
      <section aria-labelledby="h-new" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between"><h2 id="h-new" className="text-xl font-bold text-primary-900">Nouveautés</h2><Link href="/recherche?sort=newest" className="text-sm font-semibold text-primary-700 hover:underline">Tout voir</Link></div>
        {newest ? <ProductStrip hits={newest.data} /> : <p className="text-muted">Catalogue momentanément indisponible.</p>}
      </section>
    </div>
  );
}
