'use client';
import { Heart, ShoppingCart, Store } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { Skeleton } from '../primitives/skeleton';
import { UiLink } from '../lib/link';
import { cn } from '../lib/cn';
import { Price, Rating, discountPercent } from './price';

export interface ProductCardData {
  id: string;
  href: string;
  title: string;
  imageUrl: string;
  imageAlt?: string;
  price: string;
  compareAtPrice?: string | null;
  rating?: number;
  reviewCount?: number;
  storeName: string;
  inStock: boolean;
  isNew?: boolean;
  isFavorite?: boolean;
}

/**
 * Carte produit. Les actions sont asynchrones : le bouton affiche le chargement et ne peut pas être cliqué deux fois.
 * Le lien couvre la carte entière (zone tactile large) sans imbriquer de boutons dans le lien.
 */
export function ProductCard({ product, onAddToCart, onToggleFavorite, headingLevel = 3, className }: {
  product: ProductCardData;
  /** Niveau du titre selon la page (respect de la hiérarchie des titres). */
  headingLevel?: 2 | 3 | 4;
  onAddToCart: (id: string) => Promise<void> | void;
  onToggleFavorite?: (id: string, next: boolean) => Promise<void> | void;
  className?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [fav, setFav] = useState(Boolean(product.isFavorite));
  const pct = discountPercent(product.price, product.compareAtPrice);
  const Heading = `h${headingLevel}` as const;

  const add = async () => {
    setAdding(true);
    try { await onAddToCart(product.id); } finally { setAdding(false); }
  };
  const toggleFav = async () => {
    const next = !fav;
    setFav(next); // optimiste
    try { await onToggleFavorite?.(product.id, next); } catch { setFav(!next); }
  };

  return (
    <article className={cn('group relative flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-line bg-surface shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-raised)]', className)}>
      <div className="relative aspect-square overflow-hidden bg-subtle">
        <img src={product.imageUrl} alt={product.imageAlt ?? product.title} loading="lazy" decoding="async"
          className={cn('size-full object-cover transition-transform duration-300 group-hover:scale-105', !product.inStock && 'opacity-60 grayscale')} />
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {pct ? <Badge tone="accent">-{pct} %</Badge> : null}
          {product.isNew ? <Badge tone="primary">Nouveau</Badge> : null}
          {!product.inStock ? <Badge tone="neutral" className="bg-ink text-white">Épuisé</Badge> : null}
        </div>
        {onToggleFavorite ? (
          <button type="button" onClick={toggleFav} aria-pressed={fav} aria-label={fav ? `Retirer « ${product.title} » des favoris` : `Ajouter « ${product.title} » aux favoris`}
            className="absolute right-2 top-2 z-10 inline-flex size-10 items-center justify-center rounded-full bg-surface/90 text-ink shadow-[var(--shadow-card)] hover:text-danger cursor-pointer">
            <Heart className={cn('size-5', fav && 'fill-danger text-danger')} aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <p className="flex items-center gap-1 text-xs text-muted"><Store className="size-3.5" aria-hidden />{product.storeName}</p>
        <Heading className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-tight text-ink">
          <UiLink href={product.href} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{product.title}</UiLink>
        </Heading>
        {product.rating !== undefined ? <Rating value={product.rating} count={product.reviewCount} /> : null}
        <Price amount={product.price} compareAt={product.compareAtPrice} className="mt-auto" />
        <Button size="sm" block className="relative z-10 mt-1" onClick={add} loading={adding} disabled={!product.inStock}
          aria-label={product.inStock ? `Ajouter « ${product.title} » au panier` : `« ${product.title} » est épuisé`}>
          {product.inStock ? <><ShoppingCart aria-hidden />Ajouter</> : 'Épuisé'}
        </Button>
      </div>
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-line bg-surface">
      <Skeleton className="aspect-square rounded-none" />
      <div className="flex flex-col gap-2 p-3">
        <Skeleton className="h-3 w-1/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /><Skeleton className="h-5 w-1/2" /><Skeleton className="h-9 w-full" />
      </div>
    </div>
  );
}
