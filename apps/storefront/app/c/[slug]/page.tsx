import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/json-ld';
import { Listing } from '@/components/listing';
import { findCategory } from '@/lib/catalog';
import { siteUrl } from '@/lib/server-api';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const found = await findCategory((await params).slug);
  if (!found) return { title: 'Catégorie introuvable' };
  const filtered = Object.keys(await searchParams).length > 0;
  return {
    title: found.node.name, description: `${found.node.name} : produits de vendeurs vérifiés en Côte d’Ivoire, contrôlés et livrés par YIANEN.`,
    alternates: { canonical: `/c/${found.node.slug}` }, robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const found = await findCategory((await params).slug);
  if (!found) notFound();
  const { node, trail } = found;
  const crumbs = [...trail.map((c) => ({ label: c.name, href: `/c/${c.slug}` })), { label: node.name }];
  return (
    <>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        itemListElement: [...trail, node].map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${siteUrl()}/c/${c.slug}` })),
      }} />
      <Listing title={node.name} crumbs={crumbs} sp={await searchParams} scope={{ category: node.id }}
        intro={node.children.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Sous-catégories">
            {node.children.map((c) => <li key={c.id}><Link href={`/c/${c.slug}`} className="inline-flex h-9 items-center rounded-full border border-line px-3 text-sm hover:border-primary-500">{c.name}</Link></li>)}
          </ul>
        ) : undefined} />
    </>
  );
}
