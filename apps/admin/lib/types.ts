// Formes des réponses de l'API d'administration (miroir des contrôleurs NestJS).
export interface Paged<T> { data: T[]; page: number; perPage: number; total: number }
export const pages = (p: { total: number; perPage: number }) => Math.max(1, Math.ceil(p.total / p.perPage));
export const tableStatus = (r: { status: string; data: unknown }) => (r.status === 'error' ? 'error' : r.data !== undefined ? 'success' : 'loading') as 'error' | 'success' | 'loading';

export interface AdminDashboard {
  sellers?: Record<string, number>; productsPendingReview?: number; orders24h?: { count: number; amount: string }; subOrders?: Record<string, number>;
  payouts?: Record<string, number>; payoutMethodsPending?: number; pickupsToSchedule?: number; shipmentsActive?: Record<string, number>; cash?: Record<string, number>;
  openDisputes?: number; commissionRulesPending?: number; rateCardsPending?: number;
}
export interface SellerRow { id: string; legalName: string; type: string; status: string; storeName: string | null; documents: number; submittedAt: string | null }
export interface SellerDetail {
  id: string; status: string; statusReason: string | null; type: string; legalName: string; tradeName: string | null; rccm: string | null; taxId: string | null;
  owner: { id: string; name: string; email: string | null; phone: string | null }; store: { id: string; name: string; slug: string; status: string; pickupCommune: string | null } | null;
  requiredDocuments: string[]; documents: { id: string; documentType: string; mime: string; sizeBytes: number; scanStatus: string; reviewStatus: string; reviewNote: string | null; createdAt: string; downloadUrl: string | null }[];
  history?: { from: string | null; to: string; reason: string | null; at: string }[];
}
export interface ModerationRow { id: string; title: string; description: string | null; storeName: string; category: string; status: string; images: (string | null)[]; prices: string[]; submittedAt: string }
export interface OrderItem { id: string; title: string; sku: string; options: Record<string, string> | null; unitPrice: string; quantity: number; platformDiscount: string; lineTotal: string; status: string; commissions?: { type: string; base: string; ratePercent: string; amount: string; sellerNet: string; ruleType: string; ruleVersion: number }[] }
export interface AdminOrder {
  id: string; number: string; status: string; placedAt: string; expiresAt: string | null; paymentMethod: string; itemsSubtotal: string; discount: string; deliveryFee: string; total: string; currency: string;
  shippingAddress: { recipientName: string; phone: string; location: string; zone: string; street: string; landmark: string | null };
  deliveryLines: { code: string; label: string; amount: string }[]; estimatedDeliveryCost?: string | null;
  subOrders: { id: string; number: string; status: string; seller: string; store: string; items: OrderItem[] }[];
  history?: { from: string | null; to: string; actor: string; reason: string | null; at: string }[];
}
export interface PickupRow {
  id: string; subOrder: { id: string; number: string; status: string }; status: string; address: { store: string; location: string; zone: string; street: string; landmark: string | null };
  windowStart: string | null; windowEnd: string | null; items: { id: string; title: string; quantity: number; qcStatus: string }[];
}
export interface ReadyToPack { orderId: string; number: string; waitingFor: number; subOrders: { id: string; number: string; store: string; items: { id: string; title: string; quantity: number; weightKg: string; dims: { l?: number; w?: number; h?: number } | null }[] }[] }
export interface ShipmentRow { id: string; trackingNumber: string; order: string; status: string; attempts: number; codAmount: string; destination: { location: string; zone: string }; packages: number }
export interface ShipmentDetail {
  id: string; trackingNumber: string; status: string; attempts: number; codAmount: string; deliveredAt: string | null; destination: Record<string, string | null>;
  packages: { label: string; weightKg: string; billableKg: string; items: { title: string; quantity: number }[] }[];
  tracking: { code: string; label: string; at: string }[]; proofs: { type: string; recipientName: string | null; at: string; hasPhoto: boolean }[];
  cash: { id: string; collected: string; remitted: string | null; status: string }[]; costs: { type: string; amount: string; supplier: string | null; at: string }[];
  orderMargin: { fee: string; costs: string; margin: string };
}
export interface RouteRow { id: string; date: string; status: string; courier: { id: string; name: string }; stops: number; done: number; failed: number }
export interface Courier { userId: string; name: string; phone: string | null; type: string; vehicle: string | null; zones: string[]; status: string; geolocationConsent: boolean }
export interface Hub { code: string; name: string; location: string; address: string; isActive: boolean }
export interface CashRow { id: string; order: string; trackingNumber: string; courier: string; collected: string; remitted: string | null; status: string; collectedAt: string; reference: string | null; note: string | null }
export interface PayoutMethod { id: string; method: string; accountHolder: string; accountMasked: string; bankName: string | null; status: string; verifiedAt: string | null; usableFrom: string | null; isDefault: boolean; seller?: { id: string; legalName: string; store: string | null } }
export interface PayoutRow { id: string; amount: string; fee: string; currency: string; status: string; method: PayoutMethod | null; operatorReference: string | null; failureReason: string | null; paidAt: string | null; createdAt: string; seller: { id: string; store: string | null } }
export interface Wallet { currency: string; pending: string; available: string; blocked: string; paidOutTotal: string; debt: string }
export interface HoldRow { id: string; seller: string; orderItemId: string | null; amount: string; reasonType: string; reasonText: string; status: string; createdAt: string; releasedAt: string | null; releaseReason: string | null }
export interface JournalEntry { id: string; date: string; eventType: string; description: string; ref: { type: string; id: string }; lines: { account: string; label: string; debit: string; credit: string; seller: string | null }[] }
export interface TrialBalance { accounts: { code: string; name: string; type: string; debit: string; credit: string; balance: string }[]; totals: { debit: string; credit: string; balanced: boolean } }
export interface CommissionRule { id: string; ruleType: string; ratePercent: string; status: string; version: number; validFrom: string; validTo: string | null; note: string | null; product: { id: string; title: string } | null; seller: { id: string; legalName?: string } | null; category: { id: string; name: string } | null }
export interface Zone { code: string; name: string; isActive: boolean; locations: { id: string; name: string; type: string; isServiceable: boolean; codAllowed: boolean }[]; rateCards: { id: string; name: string; kind: string; status: string; validFrom: string; validTo: string | null }[] }
export interface RateCard { id: string; zone: string; name: string; kind: string; status: string; validFrom: string; validTo: string | null; weightRanges: { minKg: string; maxKg: string | null; basePrice: string; pricePerExtraKg: string | null }[]; surcharges: { code: string; label: string; lineType: string; calcType: string; value: string }[] }
export interface Coupon { code: string; type: string; value: string; usedCount: number; usageLimit: number | null; startsAt: string; endsAt: string; status: string }
export interface CategoryNode { id: string; name: string; slug: string; children: CategoryNode[] }
export interface Brand { id: string; name: string; slug: string }
export interface AuditRow { id: string; action: string; resourceType: string; resourceId: string | null; actorId: string | null; ip: string | null; createdAt: string; before: unknown; after: unknown }
export interface DisputeRow { id: string; status: string; reason: string; amount: string; order: string; subOrder: string | null; store: string | null; createdAt: string }
