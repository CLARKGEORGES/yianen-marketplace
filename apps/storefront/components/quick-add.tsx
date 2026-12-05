'use client';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';
import { ProductGrid, toast, type ProductCardData } from '@yianen/ui';
import { useCart } from '@/lib/cart';
import { errorMessage } from '@/lib/client-api';
import { productHref } from '@/lib/format';
import type { ProductDetail, ProductHit } from '@/lib/types';

export const toCards = (hits: ProductHit[]): ProductCardData[] => hits.map((p) => ({
  id: p.id, href: productHref(p), title: p.title, imageUrl: p.imageUrl ?? '', price: p.price, compareAtPrice: p.compareAtPrice,
  rating: p.reviewCount ? p.rating : undefined, reviewCount: p.reviewCount, storeName: p.storeName, inStock: p.inStock,
}));

/** Ajout rapide : variante unique → panier ; plusieurs variantes → fiche produit pour choisir. */
export function useQuickAdd() {
  const router = useRouter();
  const { add } = useCart();
  const busy = useRef(false);
  return async (id: string) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await fetch(`/v1/public/products/${id}`);
      if (!res.ok) throw new Error();
      const p = (await res.json()) as ProductDetail;
      const sellable = p.variants.filter((v) => v.inStock);
      if (p.variants.length === 1 && sellable.length === 1) {
        await add(sellable[0]!.id, 1);
        toast.success('Ajouté au panier', { description: p.title });
      } else {
        router.push(productHref(p));
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      busy.current = false;
    }
  };
}

export function ProductStrip({ hits }: { hits: ProductHit[] }) {
  const quickAdd = useQuickAdd();
  return <ProductGrid products={toCards(hits)} onAddToCart={quickAdd} headingLevel={3} />;
}
