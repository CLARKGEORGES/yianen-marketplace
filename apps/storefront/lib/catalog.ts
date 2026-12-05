import { apiGet } from './server-api';
import type { Brand, CategoryNode } from './types';

/** Catégorie par son slug et son fil d'Ariane (arbre public mis en cache 5 min). */
export async function findCategory(slug: string) {
  const tree = (await apiGet<CategoryNode[]>('/public/categories', 300)) ?? [];
  const walk = (nodes: CategoryNode[], trail: CategoryNode[]): { node: CategoryNode; trail: CategoryNode[] } | null => {
    for (const n of nodes) {
      if (n.slug === slug) return { node: n, trail };
      const r = walk(n.children, [...trail, n]);
      if (r) return r;
    }
    return null;
  };
  return walk(tree, []);
}

export async function findBrand(slug: string) {
  return ((await apiGet<Brand[]>('/public/brands', 600)) ?? []).find((b) => b.slug === slug) ?? null;
}
