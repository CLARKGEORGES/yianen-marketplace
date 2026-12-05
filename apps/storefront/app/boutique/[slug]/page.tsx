import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Alert, Rating } from '@yianen/ui';
import { JsonLd } from '@/components/json-ld';
import { Listing } from '@/components/listing';
import { apiGet, siteUrl } from '@/lib/server-api';
import type { StoreInfo } from '@/lib/types';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const store = (slug: string) => (/^[a-z0-9-]{1,120}$/.test(slug) ? apiGet<StoreInfo>(`/public/stores/${slug}`, 300) : Promise.resolve(null));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await store((await params).slug);
  return s ? { title: s.name, description: s.description?.slice(0, 160) ?? `Boutique ${s.name} sur YIANEN MARKETPLACE.`, alternates: { canonical: `/boutique/${s.slug}` } } : { title: 'Boutique introuvable' };
}

export default async function StorePage({ params, searchParams }: Props) {
  const s = await store((await params).slug);
  if (!s) notFound();
  return (
    <>
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'Store', name: s.name, url: `${siteUrl()}/boutique/${s.slug}`, ...(s.logoUrl ? { logo: s.logoUrl } : {}),
        ...(s.ratingCount ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: s.rating, reviewCount: s.ratingCount } } : {}) }} />
      <Listing title={s.name} crumbs={[{ label: 'Boutiques' }, { label: s.name }]} sp={await searchParams} scope={{ store: s.slug }}
        intro={(
          <div className="flex flex-col gap-2">
            {s.ratingCount ? <Rating value={s.rating} count={s.ratingCount} /> : null}
            {s.description ? <p className="max-w-3xl text-ink-soft">{s.description}</p> : null}
            {s.onVacation ? <Alert tone="warning" title="Boutique en congés">Les commandes reprendront à son retour.</Alert> : null}
          </div>
        )} />
    </>
  );
}
