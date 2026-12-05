// Formes des réponses de l'API publique et client (miroir des contrôleurs NestJS).
export interface CategoryNode { id: string; name: string; slug: string; children: CategoryNode[] }
export interface Brand { id: string; name: string; slug: string }
export interface ProductHit {
  id: string; slug: string; title: string; imageUrl: string | null; price: string; compareAtPrice: string | null; discountPercent: number | null;
  rating: number; reviewCount: number; storeName: string; storeSlug: string; inStock: boolean; brand: string | null;
}
export interface SearchResult { data: ProductHit[]; page: number; perPage: number; total: number; totalPages: number; facets: { brands: Record<string, number>; categories: Record<string, number> } }
export interface ProductVariant { id: string; sku: string; options: Record<string, string> | null; price: string; compareAtPrice: string | null; inStock: boolean; availableQuantity: number; lowStock: boolean }
export interface ProductDetail {
  id: string; slug: string; title: string; description: string;
  store: { name: string; slug: string; logoUrl: string | null; rating: number }; brand: { name: string; slug: string } | null;
  breadcrumb: { id: string; name: string; slug: string }[]; images: { url: string | null; alt: string }[]; attributes: { code: string; value: string }[];
  rating: number; reviewCount: number; variants: ProductVariant[];
}
export interface StoreInfo { name: string; slug: string; description: string | null; logoUrl: string | null; bannerUrl: string | null; rating: number; ratingCount: number; onVacation: boolean; since: string }

export type CartIssue = 'UNAVAILABLE' | 'OUT_OF_STOCK' | 'QUANTITY_REDUCED' | 'PRICE_CHANGED';
export interface CartLine {
  variantId: string; productId: string; title: string; slug: string; options: Record<string, string> | null; sku: string; imageUrl: string | null;
  store: { name: string; slug: string; sellerId: string }; unitPrice: string; previousPrice: string | null; quantity: number; purchasableQuantity: number; maxQuantity: number; lineTotal: string; issues: CartIssue[];
}
export interface CartView { lines: CartLine[]; groups: { store: CartLine['store']; lines: CartLine[] }[]; itemsCount: number; subtotal: string; hasIssues: boolean; cartToken?: string }

export interface PublicUser { publicId: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null; emailVerified: boolean; phoneVerified: boolean; roles: string[] }
export interface Address { id: string; label: string | null; recipientName: string; phone: string; location: { id: string; name: string }; zone: { code: string }; street: string; landmark: string | null; isDefault: boolean }
export interface DeliveryLocation { id: string; name: string; zone: string }
export interface CheckoutPreview {
  groups: { store: string; lines: { variantId: string; title: string; quantity: number; unitPrice: string; lineTotal: string }[]; subtotal: string }[];
  itemsSubtotal: string; discount: string; coupon: string | null; total: string; currency: 'XOF';
  delivery: { zone: string; parcels: number; sellersCount: number; billableKg: string; lines: { code: string; label: string; amount: string }[]; total: string };
  paymentMethods: { cashOnDelivery: { available: boolean; reason: string | null } };
}
export interface OrderItem { id: string; title: string; sku: string; options: Record<string, string> | null; unitPrice: string; quantity: number; platformDiscount: string; lineTotal: string; status: string }
export interface Order {
  id: string; number: string; status: string; placedAt: string; expiresAt: string | null; paymentMethod: string;
  itemsSubtotal: string; discount: string; deliveryFee: string; total: string; currency: string;
  shippingAddress: { recipientName: string; phone: string; location: string; street: string; landmark: string | null };
  deliveryLines: { code: string; label: string; amount: string }[];
  subOrders: { id: string; number: string; status: string; store: { name: string; slug: string }; items: OrderItem[] }[];
  cancelReason: string | null;
}
export interface OrderTracking {
  status: string;
  subOrders: { number: string; store: string; status: string; steps: { status: string; at: string }[] }[];
  shipments: { trackingNumber: string; status: string; codAmount: string; deliveredAt: string | null; items: { title: string; quantity: number }[]; events: { code: string; label: string; at: string }[] }[];
}
export interface PublicTracking { trackingNumber: string; status: string; destination: string | null; events: { code: string; label: string; at: string }[] }
export interface Paginated<T> { data: T[]; page: number; perPage: number; total: number }
