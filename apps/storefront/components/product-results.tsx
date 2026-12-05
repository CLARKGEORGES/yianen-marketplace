'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button, FilterPanel, Pagination, FilterSheet, ProductGrid, SortSelect, type FilterOptions, type ProductFilters, type SortKey } from '@yianen/ui';
import type { SearchResult } from '@/lib/types';
import { toCards, useQuickAdd } from './quick-add';

/**
 * Résultats de recherche ou de catégorie : filtres, tri et page sont dans l'URL (pages partageables et indexables).
 * Ajout rapide au panier pour un produit à variante unique ; sinon ouverture de la fiche pour choisir.
 */
export function ProductResults({ result, brandNames }: { result: SearchResult; brandNames: Record<string, string> }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const maxPrice = Math.max(10_000, ...result.data.map((p) => Number(p.price)));
  const options: FilterOptions = {
    priceFloor: 0, priceCeiling: Math.ceil(maxPrice / 5000) * 5000, priceStep: 500,
    brands: Object.entries(result.facets.brands).map(([slug, count]) => ({ slug, name: brandNames[slug] ?? slug, count })),
  };
  const current: ProductFilters = {
    priceMin: Number(sp.get('priceMin') ?? options.priceFloor), priceMax: Number(sp.get('priceMax') ?? options.priceCeiling),
    minRating: sp.get('rating') ? Number(sp.get('rating')) : null, inStockOnly: sp.get('inStock') === 'true', brands: sp.get('brand')?.split(',').filter(Boolean) ?? [],
  };
  const navigate = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') next.delete(k); else next.set(k, v); }
    if (!('page' in patch)) next.delete('page');
    router.push(`${pathname}?${next.toString()}`);
  };
  const applyFilters = (f: ProductFilters) => navigate({
    priceMin: f.priceMin > options.priceFloor ? String(f.priceMin) : null, priceMax: f.priceMax < options.priceCeiling ? String(f.priceMax) : null,
    rating: f.minRating ? String(f.minRating) : null, inStock: f.inStockOnly ? 'true' : null, brand: f.brands.length ? f.brands.join(',') : null,
  });

  const products = toCards(result.data);

  const quickAdd = useQuickAdd();

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <aside className="hidden lg:block" aria-label="Filtres"><FilterPanel value={current} options={options} onApply={applyFilters} /></aside>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted" aria-live="polite">{result.total} produit{result.total > 1 ? 's' : ''}</p>
          <div className="flex items-center gap-2">
            <div className="lg:hidden"><FilterSheet value={current} options={options} onApply={applyFilters} resultCount={result.total} /></div>
            <SortSelect value={(sp.get('sort') as SortKey | null) ?? 'relevance'} onChange={(v) => navigate({ sort: v === 'relevance' ? null : v })} />
          </div>
        </div>
        <ProductGrid products={products} onAddToCart={quickAdd} headingLevel={2}
          emptyAction={<Button variant="secondary" onClick={() => router.push(pathname)}>Effacer les filtres</Button>} />
        {result.totalPages > 1 ? <Pagination page={result.page} totalPages={result.totalPages} onPageChange={(n) => navigate({ page: String(n) })} /> : null}
      </div>
    </div>
  );
}
