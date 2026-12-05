import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Listing } from '@/components/listing';
import { findBrand } from '@/lib/catalog';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const b = await findBrand((await params).slug);
  return b ? { title: `${b.name}`, description: `Produits ${b.name} vendus sur YIANEN MARKETPLACE.`, alternates: { canonical: `/marque/${b.slug}` } } : { title: 'Marque introuvable' };
}

export default async function BrandPage({ params, searchParams }: Props) {
  const b = await findBrand((await params).slug);
  if (!b) notFound();
  const sp = await searchParams;
  return <Listing title={b.name} crumbs={[{ label: 'Marques' }, { label: b.name }]} sp={{ ...sp, brand: b.slug }} scope={{}} />;
}
