/**
 * Index « products » : un document par produit PUBLIÉ d'un vendeur APPROUVÉ dont la boutique est ACTIVE.
 * Le navigateur n'interroge jamais Meilisearch directement : l'API filtre et pagine.
 */
export const PRODUCTS_INDEX = 'products';

export interface ProductSearchDoc {
  id: string; // publicId
  slug: string;
  title: string;
  description: string; // texte brut, tronqué
  brand: string | null;
  brandSlug: string | null;
  storeName: string;
  storeSlug: string;
  sellerId: string; // publicId vendeur
  categoryIds: string[]; // catégorie + ancêtres (filtre sur une catégorie parente)
  categoryNames: string[];
  priceMin: number; // FCFA entiers (filtres et tri)
  priceMax: number;
  compareAtMax: number | null;
  discountPercent: number;
  inStock: boolean;
  rating: number;
  ratingCount: number;
  salesCount: number;
  imageKey: string | null;
  publishedAt: number; // horodatage (tri « nouveautés »)
}

export const PRODUCT_INDEX_SETTINGS = {
  searchableAttributes: ['title', 'brand', 'categoryNames', 'storeName', 'description'],
  filterableAttributes: ['categoryIds', 'brandSlug', 'sellerId', 'storeSlug', 'priceMin', 'rating', 'inStock', 'discountPercent'],
  sortableAttributes: ['priceMin', 'publishedAt', 'rating', 'salesCount'],
  rankingRules: ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness', 'salesCount:desc'],
  typoTolerance: { minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
  pagination: { maxTotalHits: 5000 },
};

export type SortKey = 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'rating' | 'best_sellers';
export const SORTS: Record<SortKey, string[]> = {
  relevance: [], price_asc: ['priceMin:asc'], price_desc: ['priceMin:desc'], newest: ['publishedAt:desc'], rating: ['rating:desc'], best_sellers: ['salesCount:desc'],
};

export interface ProductQuery {
  q?: string; categoryId?: string; brands?: string[]; storeSlug?: string; priceMin?: number; priceMax?: number;
  minRating?: number; inStock?: boolean; onSale?: boolean; sort: SortKey; page: number; perPage: number;
}

const quote = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`;

/** Construit le filtre Meilisearch à partir de paramètres validés (valeurs échappées : pas d'injection de filtre). */
export function buildFilter(q: ProductQuery): string[] {
  const f: string[] = [];
  if (q.categoryId) f.push(`categoryIds = ${quote(q.categoryId)}`);
  if (q.brands?.length) f.push(`brandSlug IN [${q.brands.map(quote).join(', ')}]`);
  if (q.storeSlug) f.push(`storeSlug = ${quote(q.storeSlug)}`);
  if (q.priceMin !== undefined) f.push(`priceMin >= ${Math.trunc(q.priceMin)}`);
  if (q.priceMax !== undefined) f.push(`priceMin <= ${Math.trunc(q.priceMax)}`);
  if (q.minRating !== undefined) f.push(`rating >= ${q.minRating}`);
  if (q.inStock) f.push('inStock = true');
  if (q.onSale) f.push('discountPercent > 0');
  return f;
}

export function stripHtml(html: string | null, max = 1000): string {
  return (html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export class MeiliError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Client HTTP minimal (fetch) : pas de dépendance ESM, utilisable par l'API et le worker. */
export class MeiliClient {
  constructor(private readonly host: string, private readonly apiKey: string, private readonly timeoutMs = 5000) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(new URL(path, this.host), {
      method,
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) throw new MeiliError(`Meilisearch ${method} ${path} → ${res.status} ${text.slice(0, 300)}`, res.status);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** Attend la fin d'une tâche asynchrone (création d'index, réglages, indexation). */
  async waitTask(taskUid: number, timeoutMs = 30_000): Promise<void> {
    const start = Date.now();
    for (;;) {
      const t = await this.request<{ status: string; error?: { message: string } }>('GET', `/tasks/${taskUid}`);
      if (t.status === 'succeeded') return;
      if (t.status === 'failed' || t.status === 'canceled') throw new MeiliError(`Tâche ${taskUid} : ${t.error?.message ?? t.status}`, 500);
      if (Date.now() - start > timeoutMs) throw new MeiliError(`Tâche ${taskUid} : délai dépassé`, 504);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async ensureProductsIndex(indexName = PRODUCTS_INDEX): Promise<void> {
    try {
      await this.request('GET', `/indexes/${indexName}`);
    } catch (e) {
      if (!(e instanceof MeiliError) || e.status !== 404) throw e;
      const t = await this.request<{ taskUid: number }>('POST', '/indexes', { uid: indexName, primaryKey: 'id' });
      await this.waitTask(t.taskUid);
    }
    const s = await this.request<{ taskUid: number }>('PATCH', `/indexes/${indexName}/settings`, PRODUCT_INDEX_SETTINGS);
    await this.waitTask(s.taskUid);
  }

  async upsert(docs: ProductSearchDoc[], indexName = PRODUCTS_INDEX, wait = false) {
    if (!docs.length) return;
    const t = await this.request<{ taskUid: number }>('PUT', `/indexes/${indexName}/documents?primaryKey=id`, docs);
    if (wait) await this.waitTask(t.taskUid);
  }

  async remove(ids: string[], indexName = PRODUCTS_INDEX, wait = false) {
    if (!ids.length) return;
    const t = await this.request<{ taskUid: number }>('POST', `/indexes/${indexName}/documents/delete-batch`, ids);
    if (wait) await this.waitTask(t.taskUid);
  }

  async search(q: ProductQuery, indexName = PRODUCTS_INDEX) {
    return this.request<{
      hits: ProductSearchDoc[]; totalHits: number; totalPages: number; page: number; hitsPerPage: number;
      facetDistribution?: Record<string, Record<string, number>>;
    }>('POST', `/indexes/${indexName}/search`, {
      q: q.q ?? '', filter: buildFilter(q), sort: SORTS[q.sort], page: q.page, hitsPerPage: q.perPage,
      facets: ['brandSlug', 'categoryIds'], attributesToRetrieve: ['*'],
    });
  }

  async suggest(prefix: string, limit = 6, indexName = PRODUCTS_INDEX) {
    return this.request<{ hits: Pick<ProductSearchDoc, 'id' | 'slug' | 'title'>[] }>('POST', `/indexes/${indexName}/search`, {
      q: prefix, limit, attributesToRetrieve: ['id', 'slug', 'title'],
    });
  }
}
export { ProductIndexer } from './indexer';
