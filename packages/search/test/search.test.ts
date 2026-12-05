import { buildFilter, MeiliClient, stripHtml } from '../src';

describe('filtres', () => {
  it('construit et échappe', () => {
    expect(buildFilter({ sort: 'relevance', page: 1, perPage: 20 })).toEqual([]);
    expect(buildFilter({
      q: 'pagne', categoryId: 'C1', brands: ['uniwax', 'a"b'], storeSlug: 'maison', priceMin: 1000.7, priceMax: 50000, minRating: 4, inStock: true, onSale: true,
      sort: 'price_asc', page: 1, perPage: 20,
    })).toEqual([
      'categoryIds = "C1"', 'brandSlug IN ["uniwax", "a\\"b"]', 'storeSlug = "maison"', 'priceMin >= 1000', 'priceMin <= 50000', 'rating >= 4', 'inStock = true', 'discountPercent > 0',
    ]);
  });
  it('texte brut', () => {
    expect(stripHtml('<p>Pagne&nbsp;<b>wax</b></p>\n\n coton')).toBe('Pagne wax coton');
    expect(stripHtml(null)).toBe('');
    expect(stripHtml('abcdef', 3)).toBe('abc');
  });
});

describe('MeiliClient (Meilisearch réel)', () => {
  const host = process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700';
  const key = process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min';
  const index = `test_products_${Date.now()}`;
  const client = new MeiliClient(host, key);
  const doc = (id: string, over = {}) => ({
    id, slug: id, title: `Pagne ${id}`, description: 'coton', brand: 'Uniwax', brandSlug: 'uniwax', storeName: 'Maison', storeSlug: 'maison', sellerId: 'S1',
    categoryIds: ['C-mode', 'C-pagnes'], categoryNames: ['Mode', 'Pagnes'], priceMin: 15000, priceMax: 15000, compareAtMax: null, discountPercent: 0,
    inStock: true, rating: 4.5, ratingCount: 3, salesCount: 0, imageKey: null, publishedAt: 1, ...over,
  });
  afterAll(() => client.request('DELETE', `/indexes/${index}`).catch(() => undefined));

  it('création, indexation, filtre, tri, suppression', async () => {
    await client.ensureProductsIndex(index);
    await client.ensureProductsIndex(index); // idempotent
    await client.upsert([doc('a', { priceMin: 5000 }), doc('b', { priceMin: 30000, inStock: false }), doc('c', { brandSlug: 'woodin', priceMin: 12000 })], index, true);
    const r = await client.search({ q: 'pagne', inStock: true, sort: 'price_asc', page: 1, perPage: 10, categoryId: 'C-mode' }, index);
    expect(r.hits.map((h) => h.id)).toEqual(['a', 'c']);
    expect(r.facetDistribution?.brandSlug).toEqual({ uniwax: 1, woodin: 1 });
    expect((await client.suggest('pag', 2, index)).hits).toHaveLength(2);
    await client.remove(['a'], index, true);
    expect((await client.search({ sort: 'relevance', page: 1, perPage: 10 }, index)).totalHits).toBe(2);
    await client.upsert([], index);
    await client.remove([], index);
  });
  it('erreurs explicites', async () => {
    await expect(new MeiliClient(host, 'mauvaise-cle').request('GET', '/indexes')).rejects.toThrow(/40[13]/);
    await expect(client.waitTask(999_999_999, 50)).rejects.toThrow();
  });
});
