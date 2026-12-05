'use client';
import type { ReactNode } from 'react';
import { EmptyState, ErrorState } from '../feedback/states';
import { cn } from '../lib/cn';
import { ProductCard, ProductCardSkeleton, type ProductCardData } from './product-card';

/** Grille responsive : 2 colonnes sur mobile → 5 sur grand écran, avec états chargement / vide / erreur. */
export function ProductGrid({ products, headingLevel = 3, status = 'success', onAddToCart, onToggleFavorite, onRetry, emptyAction, skeletonCount = 10, className }: {
  products: ProductCardData[];
  headingLevel?: 2 | 3 | 4;
  status?: 'loading' | 'error' | 'success';
  onAddToCart: (id: string) => Promise<void> | void;
  onToggleFavorite?: (id: string, next: boolean) => Promise<void> | void;
  onRetry?: () => void;
  emptyAction?: ReactNode;
  skeletonCount?: number;
  className?: string;
}) {
  const grid = cn('grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5', className);
  if (status === 'error') return <ErrorState title="Impossible de charger les produits" onRetry={onRetry} />;
  if (status === 'loading') {
    return (
      <div className={grid} role="status" aria-busy="true" aria-label="Chargement des produits">
        {Array.from({ length: skeletonCount }, (_, i) => <ProductCardSkeleton key={i} />)}
      </div>
    );
  }
  if (products.length === 0) {
    return <EmptyState title="Aucun produit trouvé" description="Modifiez vos filtres ou essayez une autre recherche." action={emptyAction} />;
  }
  return (
    <ul className={grid}>
      {products.map((p) => (
        <li key={p.id} className="flex"><ProductCard className="w-full" headingLevel={headingLevel} product={p} onAddToCart={onAddToCart} onToggleFavorite={onToggleFavorite} /></li>
      ))}
    </ul>
  );
}
