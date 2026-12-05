import { Controller, Get, Inject, NotFoundException, Param, Query, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MeiliClient } from '@yianen/search';
import { productSearchQuerySchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { Public } from '../access/decorators';
import { ZodPipe } from '../common/zod';
import { API_ENV, type ApiEnv } from '../config/env';
import { PrismaService } from '../infra/prisma.service';
import { RateLimit } from '../security/rate-limit';
import { MediaService } from './media.service';

const visibleProduct = { status: 'PUBLISHED' as const, deletedAt: null, seller: { status: 'APPROVED' as const }, store: { status: 'ACTIVE' as const } };

/** Catalogue public : seuls les produits publiés de vendeurs approuvés et de boutiques actives sont visibles. */
@ApiTags('Catalogue public')
@Public()
@Controller('public')
export class PublicCatalogController {
  private readonly meili: MeiliClient;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv, private readonly prisma: PrismaService, private readonly media: MediaService) {
    this.meili = new MeiliClient(env.MEILISEARCH_HOST, env.MEILISEARCH_API_KEY);
  }

  @Get('products')
  @RateLimit({ name: 'search-ip', limit: 600, windowSeconds: 60, by: ['ip'] })
  @ApiOperation({ operationId: 'publicProductsSearch', summary: 'Recherche, filtres (catégorie, marque, boutique, prix, note, stock, promotion), tri, pagination' })
  async search(@Query(new ZodPipe(productSearchQuerySchema)) q: z.output<typeof productSearchQuerySchema>) {
    try {
      const r = await this.meili.search({
        q: q.q, categoryId: q.category, brands: q.brand, storeSlug: q.store, priceMin: q.priceMin, priceMax: q.priceMax,
        minRating: q.rating, inStock: q.inStock, onSale: q.onSale, sort: q.sort, page: q.page, perPage: q.perPage,
      }, this.env.MEILISEARCH_PRODUCTS_INDEX);
      return {
        data: r.hits.map((h) => ({
          id: h.id, slug: h.slug, title: h.title, imageUrl: this.media.url(h.imageKey), price: String(h.priceMin), compareAtPrice: h.compareAtMax ? String(h.compareAtMax) : null,
          discountPercent: h.discountPercent, rating: h.rating, reviewCount: h.ratingCount, storeName: h.storeName, storeSlug: h.storeSlug, inStock: h.inStock, brand: h.brand,
        })),
        page: r.page, perPage: r.hitsPerPage, total: r.totalHits, totalPages: r.totalPages,
        facets: { brands: r.facetDistribution?.brandSlug ?? {}, categories: r.facetDistribution?.categoryIds ?? {} },
      };
    } catch {
      throw new ServiceUnavailableException({ code: 'SEARCH_UNAVAILABLE', message: 'Recherche momentanément indisponible' });
    }
  }

  @Get('search/suggest')
  @RateLimit({ name: 'suggest-ip', limit: 1200, windowSeconds: 60, by: ['ip'] })
  @ApiOperation({ operationId: 'publicSearchSuggest', summary: 'Suggestions : produits, catégories, marques, boutiques' })
  async suggest(@Query('q', new ZodPipe(z.string().trim().min(2).max(60))) term: string) {
    const [products, categories, brands, stores] = await Promise.all([
      this.meili.suggest(term, 5, this.env.MEILISEARCH_PRODUCTS_INDEX).then((r) => r.hits).catch(() => []),
      this.prisma.client.category.findMany({ where: { isActive: true, name: { contains: term } }, take: 3, orderBy: { depth: 'asc' } }),
      this.prisma.client.brand.findMany({ where: { isActive: true, name: { contains: term } }, take: 3 }),
      this.prisma.client.store.findMany({ where: { status: 'ACTIVE', seller: { status: 'APPROVED' }, name: { contains: term } }, take: 3 }),
    ]);
    return [
      ...products.map((p) => ({ id: p.id, label: p.title, kind: 'product' as const, href: `/p/${p.slug}-${p.id}` })),
      ...categories.map((c) => ({ id: c.id.toString(), label: c.name, kind: 'category' as const, href: `/c/${c.slug}` })),
      ...brands.map((b) => ({ id: b.id.toString(), label: b.name, kind: 'brand' as const, href: `/marque/${b.slug}` })),
      ...stores.map((s) => ({ id: s.publicId, label: s.name, kind: 'store' as const, href: `/boutique/${s.slug}` })),
    ];
  }

  @Get('products/:id')
  @ApiOperation({ operationId: 'publicProductGet', summary: 'Fiche produit publique' })
  async product(@Param('id', new ZodPipe(ulidSchema)) id: string) {
    const p = await this.prisma.client.product.findFirst({
      where: { publicId: id, ...visibleProduct },
      include: {
        store: true, brand: true, category: true, images: { orderBy: { position: 'asc' } }, attributes: true,
        variants: { where: { isActive: true, deletedAt: null }, include: { inventory: true }, orderBy: { id: 'asc' } },
      },
    });
    if (!p || p.variants.length === 0) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Produit introuvable' });
    const crumbIds = p.category.path.split('/').filter(Boolean).map(BigInt);
    const crumbs = await this.prisma.client.category.findMany({ where: { id: { in: crumbIds } } });
    return {
      id: p.publicId, slug: p.slug, title: p.title, description: p.description,
      store: { name: p.store.name, slug: p.store.slug, logoUrl: this.media.url(p.store.logoKey), rating: Number(p.store.ratingAvg) },
      brand: p.brand ? { name: p.brand.name, slug: p.brand.slug } : null,
      breadcrumb: crumbIds.map((cid) => crumbs.find((c) => c.id === cid)).filter(Boolean).map((c) => ({ id: c!.id.toString(), name: c!.name, slug: c!.slug })),
      images: p.images.map((i) => ({ url: this.media.url(i.s3Key), alt: i.alt ?? p.title })),
      attributes: p.attributes.map((a) => ({ code: a.attributeCode, value: a.value })),
      rating: Number(p.ratingAvg), reviewCount: p.ratingCount,
      variants: p.variants.map((v) => {
        const available = v.inventory.reduce((s, i) => s + i.onHand - i.reserved, 0);
        // Quantité exacte masquée au-delà de 20 (information concurrentielle)
        return { id: v.publicId, sku: v.sku, options: v.optionValues, price: v.price.toFixed(0), compareAtPrice: v.compareAtPrice?.toFixed(0) ?? null,
          inStock: available > 0, availableQuantity: available > 0 ? Math.min(available, 20) : 0, lowStock: available > 0 && available <= 5 };
      }),
    };
  }

  @Get('stores/:slug')
  @ApiOperation({ operationId: 'publicStoreGet', summary: 'Boutique publique' })
  async store(@Param('slug', new ZodPipe(z.string().regex(/^[a-z0-9-]{1,120}$/))) slug: string) {
    const s = await this.prisma.client.store.findFirst({ where: { slug, status: { in: ['ACTIVE', 'VACATION'] }, seller: { status: 'APPROVED' } } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Boutique introuvable' });
    return { name: s.name, slug: s.slug, description: s.description, logoUrl: this.media.url(s.logoKey), bannerUrl: this.media.url(s.bannerKey),
      rating: Number(s.ratingAvg), ratingCount: s.ratingCount, onVacation: s.status === 'VACATION', since: s.createdAt.toISOString() };
  }

  @Get('delivery-locations')
  @ApiOperation({ operationId: 'publicDeliveryLocations', summary: 'Communes desservies (choix de l’adresse de livraison)' })
  async locations() {
    const rows = await this.prisma.client.deliveryLocation.findMany({ where: { isServiceable: true, type: { not: 'REGION' }, zone: { isActive: true } }, include: { zone: true }, orderBy: { name: 'asc' } });
    return rows.map((l) => ({ id: l.id.toString(), name: l.name, zone: l.zone.code }));
  }

  /** Plan du site : contenus publics indexables, par tranches de 5 000 (sitemaps multiples). */
  @Get('sitemap')
  @RateLimit({ name: 'sitemap-ip', limit: 60, windowSeconds: 60, by: ['ip'] })
  @ApiOperation({ operationId: 'publicSitemap', summary: 'Entrées du plan du site : produits, boutiques, catégories' })
  async sitemap(@Query(new ZodPipe(z.object({ type: z.enum(['products', 'stores', 'categories']), page: z.coerce.number().int().min(1).max(100).default(1) }))) q: { type: 'products' | 'stores' | 'categories'; page: number }) {
    const take = 5000;
    const skip = (q.page - 1) * take;
    if (q.type === 'products') {
      const [rows, total] = await Promise.all([
        this.prisma.client.product.findMany({ where: { ...visibleProduct, variants: { some: { isActive: true, deletedAt: null } } }, select: { publicId: true, slug: true, updatedAt: true }, orderBy: { id: 'asc' }, skip, take }),
        this.prisma.client.product.count({ where: visibleProduct }),
      ]);
      return { total, pages: Math.max(1, Math.ceil(total / take)), entries: rows.map((r) => ({ path: `/p/${r.slug}-${r.publicId}`, lastModified: r.updatedAt.toISOString() })) };
    }
    if (q.type === 'stores') {
      const rows = await this.prisma.client.store.findMany({ where: { status: { in: ['ACTIVE', 'VACATION'] }, seller: { status: 'APPROVED' } }, select: { slug: true, updatedAt: true }, orderBy: { id: 'asc' }, skip, take });
      return { total: rows.length, pages: 1, entries: rows.map((r) => ({ path: `/boutique/${r.slug}`, lastModified: r.updatedAt.toISOString() })) };
    }
    const rows = await this.prisma.client.category.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true }, orderBy: { id: 'asc' }, skip, take });
    return { total: rows.length, pages: 1, entries: rows.map((r) => ({ path: `/c/${r.slug}`, lastModified: r.updatedAt.toISOString() })) };
  }
}
