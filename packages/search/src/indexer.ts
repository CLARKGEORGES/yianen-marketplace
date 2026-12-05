// ProductIndexer : couvert par les tests e2e de l'API (catalog.e2e-spec) et du worker (search-indexing.e2e-spec).
import type { PrismaClient } from '@yianen/database';
import { MeiliClient, stripHtml, type ProductSearchDoc } from './index';

const productInclude = {
  seller: { select: { publicId: true, status: true } },
  store: { select: { name: true, slug: true, status: true } },
  brand: { select: { name: true, slug: true } },
  category: { select: { path: true } },
  images: { orderBy: { position: 'asc' as const }, take: 1, select: { s3Key: true } },
  variants: { where: { isActive: true, deletedAt: null }, include: { inventory: true } },
};

/**
 * Synchronise l'index avec la base : un produit n'est visible que s'il est PUBLIÉ, non supprimé,
 * que son vendeur est APPROUVÉ, sa boutique ACTIVE, et qu'il a au moins une variante active.
 * Opérations idempotentes : rejouer un événement ne crée jamais d'incohérence.
 */
export class ProductIndexer {
  constructor(private readonly prisma: PrismaClient, private readonly meili: MeiliClient, private readonly index = 'products') {}

  private async categoryNames(path: string): Promise<{ ids: string[]; names: string[] }> {
    const ids = path.split('/').filter(Boolean);
    const rows = await this.prisma.category.findMany({ where: { id: { in: ids.map(BigInt) } }, select: { id: true, name: true } });
    const byId = new Map(rows.map((r) => [r.id.toString(), r.name]));
    return { ids, names: ids.map((i) => byId.get(i)).filter((n): n is string => !!n) };
  }

  async toDoc(publicId: string): Promise<ProductSearchDoc | null> {
    const p = await this.prisma.product.findUnique({ where: { publicId }, include: productInclude });
    if (!p || p.status !== 'PUBLISHED' || p.deletedAt || p.seller.status !== 'APPROVED' || p.store.status !== 'ACTIVE' || p.variants.length === 0) return null;
    const prices = p.variants.map((v) => Math.round(Number(v.price)));
    const compare = p.variants.map((v) => (v.compareAtPrice ? Math.round(Number(v.compareAtPrice)) : 0));
    const discount = Math.max(0, ...p.variants.map((v) => {
      const c = v.compareAtPrice ? Number(v.compareAtPrice) : 0;
      const pr = Number(v.price);
      return c > pr ? Math.floor(((c - pr) * 100) / c) : 0;
    }));
    const cats = await this.categoryNames(p.category.path);
    return {
      id: p.publicId, slug: p.slug, title: p.title, description: stripHtml(p.description),
      brand: p.brand?.name ?? null, brandSlug: p.brand?.slug ?? null, storeName: p.store.name, storeSlug: p.store.slug, sellerId: p.seller.publicId,
      categoryIds: cats.ids, categoryNames: cats.names,
      priceMin: Math.min(...prices), priceMax: Math.max(...prices), compareAtMax: Math.max(...compare) || null, discountPercent: discount,
      inStock: p.variants.some((v) => v.inventory.some((i) => i.onHand - i.reserved > 0)),
      rating: Number(p.ratingAvg), ratingCount: p.ratingCount, salesCount: p.salesCount,
      imageKey: p.images[0]?.s3Key ?? null, publishedAt: (p.publishedAt ?? p.updatedAt).getTime(),
    };
  }

  async syncProduct(publicId: string, wait = false): Promise<'upserted' | 'removed'> {
    const doc = await this.toDoc(publicId);
    if (doc) { await this.meili.upsert([doc], this.index, wait); return 'upserted'; }
    await this.meili.remove([publicId], this.index, wait);
    return 'removed';
  }

  /** Tous les produits d'un vendeur (suspension, réactivation, fermeture, renommage de boutique). */
  async syncSeller(sellerPublicId: string, wait = false): Promise<number> {
    const products = await this.prisma.product.findMany({ where: { seller: { publicId: sellerPublicId } }, select: { publicId: true } });
    for (const p of products) await this.syncProduct(p.publicId, wait);
    return products.length;
  }

  /** Reconstruction complète (par lots) : à lancer après une restauration ou un changement de réglages. */
  async rebuild(batch = 200): Promise<number> {
    await this.meili.ensureProductsIndex(this.index);
    let cursor: bigint | undefined;
    let total = 0;
    for (;;) {
      const rows = await this.prisma.product.findMany({ where: cursor ? { id: { gt: cursor } } : {}, orderBy: { id: 'asc' }, take: batch, select: { id: true, publicId: true } });
      if (!rows.length) break;
      const docs: ProductSearchDoc[] = [];
      const gone: string[] = [];
      for (const r of rows) { const d = await this.toDoc(r.publicId); if (d) docs.push(d); else gone.push(r.publicId); }
      await this.meili.upsert(docs, this.index, true);
      await this.meili.remove(gone, this.index, true);
      total += docs.length;
      cursor = rows[rows.length - 1]!.id;
    }
    return total;
  }
}
