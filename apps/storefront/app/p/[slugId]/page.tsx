import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { Breadcrumb, Rating } from '@yianen/ui';
import { Gallery } from '@/components/gallery';
import { JsonLd } from '@/components/json-ld';
import { ProductPurchase } from '@/components/product-purchase';
import { productHref } from '@/lib/format';
import { apiGet, siteUrl } from '@/lib/server-api';
import type { ProductDetail } from '@/lib/types';

type Props = { params: Promise<{ slugId: string }> };
const ULID = /([0-9A-HJKMNP-TV-Z]{26})$/;

async function load(slugId: string) {
  const id = ULID.exec(slugId)?.[1];
  return id ? apiGet<ProductDetail>(`/public/products/${id}`, 60) : null;
}
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await load((await params).slugId);
  if (!p) return { title: 'Produit introuvable' };
  const image = p.images.find((i) => i.url)?.url;
  return {
    title: p.title, description: plain(p.description).slice(0, 160), alternates: { canonical: productHref(p) },
    openGraph: { type: 'website', title: p.title, url: productHref(p), ...(image ? { images: [{ url: image }] } : {}) },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slugId } = await params;
  const p = await load(slugId);
  if (!p) notFound();
  if (slugId !== `${p.slug}-${p.id}`) permanentRedirect(productHref(p)); // une seule URL par produit
  const url = `${siteUrl()}${productHref(p)}`;
  return (
    <article className="flex flex-col gap-6">
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'Product', name: p.title, url, sku: p.variants[0]?.sku, description: plain(p.description).slice(0, 500),
        image: p.images.map((i) => i.url).filter(Boolean), ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand.name } } : {}),
        ...(p.reviewCount ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.reviewCount } } : {}),
        offers: p.variants.map((v) => ({
          '@type': 'Offer', sku: v.sku, price: v.price, priceCurrency: 'XOF', url,
          availability: v.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', seller: { '@type': 'Organization', name: p.store.name },
        })),
      }} />
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: p.breadcrumb.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${siteUrl()}/c/${c.slug}` })) }} />
      <Breadcrumb items={[{ label: 'Accueil', href: '/' }, ...p.breadcrumb.map((c) => ({ label: c.name, href: `/c/${c.slug}` })), { label: p.title }]} />
      <div className="grid gap-8 lg:grid-cols-2">
        <Gallery images={p.images} title={p.title} />
        <div className="flex flex-col gap-4">
          <h1 className="text-2xl font-bold text-primary-900 sm:text-3xl">{p.title}</h1>
          <p className="text-sm text-ink-soft">
            Vendu par <Link href={`/boutique/${p.store.slug}`} className="font-semibold text-primary-700 hover:underline">{p.store.name}</Link>
            {p.brand ? <> · Marque <Link href={`/marque/${p.brand.slug}`} className="font-semibold text-primary-700 hover:underline">{p.brand.name}</Link></> : null}
          </p>
          {p.reviewCount ? <Rating value={p.rating} count={p.reviewCount} size="md" /> : null}
          <ProductPurchase title={p.title} variants={p.variants} />
          <ul className="rounded-xl bg-subtle p-4 text-sm text-ink-soft">
            <li>Contrôlé par YIANEN avant expédition.</li>
            <li>Livraison organisée par YIANEN ; frais calculés selon votre commune avant de valider.</li>
          </ul>
        </div>
      </div>
      <section aria-labelledby="h-desc" className="flex flex-col gap-3">
        <h2 id="h-desc" className="text-xl font-bold text-primary-900">Description</h2>
        {/* Description nettoyée côté API (liste blanche de balises) à l'enregistrement */}
        <div className="prose max-w-none" dangerouslySetInnerHTML={{ __html: p.description }} />
        {p.attributes.length ? (
          <dl className="grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            {p.attributes.map((a) => <div key={a.code} className="contents"><dt className="font-semibold">{a.code}</dt><dd>{a.value}</dd></div>)}
          </dl>
        ) : null}
      </section>
    </article>
  );
}
