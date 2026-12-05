// Formes des réponses de l'API vendeur (miroir des contrôleurs NestJS).
export interface Paged<T> { data: T[]; page: number; perPage: number; total: number; totalPages?: number }
export const pages = (p: { total: number; perPage: number }) => Math.max(1, Math.ceil(p.total / p.perPage));

export interface SellerDocument { id: string; documentType: string; mime: string; sizeBytes: number; scanStatus: string; reviewStatus: string; reviewNote: string | null; createdAt: string }
export interface Application {
  id: string; status: string; statusReason: string | null; type: 'INDIVIDUAL' | 'COMPANY'; legalName: string; tradeName: string | null; rccm: string | null; taxId: string | null;
  submittedAt: string | null; approvedAt: string | null;
  store: { id: string; name: string; slug: string; description: string | null; email: string | null; phone: string | null; status: string } | null;
  pickup: { locationId: string; locationName: string; street: string; landmark: string | null; recipientName: string; phone: string } | null;
  requiredDocuments: string[]; documents: SellerDocument[];
}
export interface Store { id: string; name: string; slug: string; description: string | null; email: string | null; phone: string | null; status: string; logoUrl: string | null; bannerUrl: string | null; sellerStatus: string }
export interface ProductRow { id: string; title: string; status: string; moderationReason: string | null; imageUrl: string | null; priceMin: string | null; available: number; updatedAt: string }
export interface Variant {
  id: string; sku: string; optionValues: Record<string, string> | null; price: string; compareAtPrice: string | null; weightKg: string; lengthCm: string; widthCm: string; heightCm: string;
  isFragile: boolean; isOversize: boolean; isActive: boolean; stock: { onHand: number; reserved: number; available: number };
}
export interface Product {
  id: string; slug: string; title: string; description: string | null; status: string; moderationReason: string | null; version: number;
  category: { id: string; name: string }; brand: { id: string; name: string } | null; images: { key: string; url: string | null; alt: string | null }[];
  attributes: { code: string; value: string }[]; variants: Variant[]; publishedAt: string | null; updatedAt: string;
}
export interface SubOrderItem { id: string; title: string; sku: string; options: Record<string, string> | null; unitPrice: string; quantity: number; platformDiscount: string; lineTotal: string; status: string; commission: { ratePercent: string; amount: string; sellerNet: string } | null }
export interface SubOrder { id: string; number: string; status: string; createdAt: string; acceptDeadline: string | null; paymentMethod: string; destination: { location: string; zone: string }; itemsSubtotal: string; items: SubOrderItem[] }
export interface Pickup { id: string; subOrder: string; status: string; windowStart: string | null; windowEnd: string | null; pickedUpAt: string | null; items: { title: string; quantity: number; qcStatus: string; qcNote: string | null }[] }
export interface Wallet { currency: string; pending: string; available: string; blocked: string; paidOutTotal: string; debt: string; payoutsInProgress?: string; updatedAt: string }
export interface PayoutMethod { id: string; method: string; accountHolder: string; accountMasked: string; bankName: string | null; status: string; verifiedAt: string | null; usableFrom: string | null; isDefault: boolean }
export interface Payout { id: string; amount: string; fee: string; status: string; method: PayoutMethod | null; operatorReference: string | null; failureReason: string | null; paidAt: string | null; createdAt: string }
export interface DisputeRow { id: string; status: string; reason: string; amount: string; order: string; subOrder: string | null; store: string | null; createdAt: string }
export interface DisputeView {
  id: string; status: string; reason: string; reasonLabel: string; amountInDispute: string; order: string; subOrder: string | null; store: string | null;
  items: { title: string; quantity: number; lineTotal: string }[]; resolution: string | null; createdAt: string; closedAt: string | null; fundsHeld?: boolean;
  messages: { from: 'CUSTOMER' | 'SELLER' | 'AGENT'; author: string | null; body: string; at: string }[];
}
export interface Dashboard {
  orders: Record<string, number>; products: Record<string, number>; lowStock: number; openDisputes: number; pendingPickups: number;
  sales30d: { orders: number; amount: string; byDay: { day: string; amount: string }[] };
  wallet: { pending: string; available: string; blocked: string; debt: string } | null;
}
export interface CategoryNode { id: string; name: string; slug: string; children: CategoryNode[] }
export interface Brand { id: string; name: string; slug: string }
export interface Location { id: string; name: string; zone: string }
export interface WalletEntry { bucket: string; amount: string; eventType: string; description: string; at: string }
export interface CommissionRow { subOrder: string; item: string; quantity: number; type: string; base: string; ratePercent: string; commission: string; sellerNet: string; ruleType: string; at: string }
export interface HoldRow { id: string; subOrder: string | null; item: string | null; amount: string; reasonType: string; reasonText: string; status: string; createdAt: string; releasedAt: string | null }
export interface EligibilityRow { subOrder: string; item: string; net: string; eligibleAt: string; status: string; eligible: string; blocked: string; paymentReconciled: boolean }
