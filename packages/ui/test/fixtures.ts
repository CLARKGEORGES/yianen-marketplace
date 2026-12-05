import type { ProductCardData } from '../src';

export const product = (over: Partial<ProductCardData> = {}): ProductCardData => ({
  id: 'p1', href: '/p/p1', title: 'Pagne wax 6 yards', imageUrl: '/img.jpg', price: '15000.00', compareAtPrice: '20000.00',
  rating: 4.5, reviewCount: 12, storeName: 'Boutique Test', inStock: true, ...over,
});
