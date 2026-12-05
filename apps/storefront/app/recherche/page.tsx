import type { Metadata } from 'next';
import { Listing } from '@/components/listing';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = (await searchParams).q;
  // Résultats de recherche : non indexés (contenu dupliqué), mais liens suivis
  return { title: q ? `Recherche « ${String(q)} »` : 'Tous les produits', robots: { index: false, follow: true }, alternates: { canonical: '/recherche' } };
}

export default async function SearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q : '';
  return <Listing title={q ? `Résultats pour « ${q} »` : 'Tous les produits'} crumbs={[{ label: 'Recherche' }]} sp={sp} scope={{}} />;
}
