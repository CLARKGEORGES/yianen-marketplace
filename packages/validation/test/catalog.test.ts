import { productInputSchema, productSearchQuerySchema, sellerApplicationSchema, variantInputSchema, documentReviewSchema } from '../src';

const variant = { sku: 'WAX-6Y', price: '15000', weightKg: '0.6', lengthCm: 30, widthCm: 25, heightCm: 4 };

describe('catalogue', () => {
  it('variante : FCFA entiers, prix barré supérieur', () => {
    expect(variantInputSchema.parse({ ...variant, price: 15000 }).price).toBe('15000');
    expect(variantInputSchema.parse({ ...variant, price: '15000.00' }).price).toBe('15000');
    expect(variantInputSchema.safeParse({ ...variant, price: '150.5' }).success).toBe(false);
    expect(variantInputSchema.safeParse({ ...variant, compareAtPrice: '10000' }).success).toBe(false);
    expect(variantInputSchema.safeParse({ ...variant, weightKg: 0 }).success).toBe(false);
    expect(variantInputSchema.safeParse({ ...variant, sku: 'a b' }).success).toBe(false);
  });
  it('produit : SKU uniques', () => {
    const base = { title: 'Pagne wax 6 yards', categoryId: '12', variants: [variant] };
    expect(productInputSchema.parse(base).images).toEqual([]);
    expect(productInputSchema.safeParse({ ...base, variants: [variant, { ...variant, sku: 'wax-6y' }] }).success).toBe(false);
  });
  it('recherche publique : paramètres bornés', () => {
    expect(productSearchQuerySchema.parse({ brand: 'uniwax,woodin', inStock: 'true' })).toMatchObject({ brand: ['uniwax', 'woodin'], inStock: true, sort: 'relevance', page: 1, perPage: 24 });
    expect(productSearchQuerySchema.parse({ brand: ['a', 'b'] }).brand).toEqual(['a', 'b']);
    expect(productSearchQuerySchema.parse({}).brand).toBeUndefined();
    expect(productSearchQuerySchema.safeParse({ perPage: '500' }).success).toBe(false);
    expect(productSearchQuerySchema.safeParse({ category: '1 OR 1=1' }).success).toBe(false);
  });
});

describe('vendeurs', () => {
  const app = {
    type: 'INDIVIDUAL', legalName: 'Adjoua Koffi', store: { name: 'Maison Adjoua' },
    pickup: { locationId: '4', street: 'Cocody Angré 8e tranche', recipientName: 'Adjoua', phone: '0707123456' },
  };
  it('candidature : téléphone normalisé, RCCM pour les entreprises', () => {
    expect(sellerApplicationSchema.parse(app).pickup.phone).toBe('+2250707123456');
    expect(sellerApplicationSchema.safeParse({ ...app, type: 'COMPANY' }).success).toBe(false);
    expect(sellerApplicationSchema.safeParse({ ...app, store: { name: 'Boutique', phone: '123' } }).success).toBe(false);
  });
  it('refus de pièce : motif obligatoire', () => {
    expect(documentReviewSchema.safeParse({ decision: 'REJECTED' }).success).toBe(false);
    expect(documentReviewSchema.safeParse({ decision: 'ACCEPTED' }).success).toBe(true);
    expect(documentReviewSchema.safeParse({ decision: 'REJECTED', note: 'flou' }).success).toBe(false);
    expect(documentReviewSchema.safeParse({ decision: 'REJECTED', note: 'Pièce expirée en 2024' }).success).toBe(true);
  });
});
