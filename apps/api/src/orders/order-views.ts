import type { Prisma } from '@yianen/database';

export const orderInclude = {
  subOrders: { include: { seller: { include: { store: true } }, items: { include: { commissions: true } } }, orderBy: { id: 'asc' } },
  deliveryQuote: { include: { items: true } },
  statusHistory: { orderBy: { id: 'asc' } },
} satisfies Prisma.OrderInclude;
type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

const item = (i: FullOrder['subOrders'][number]['items'][number]) => ({
  id: i.publicId, title: i.titleSnapshot, sku: i.skuSnapshot, options: i.optionsSnapshot, unitPrice: i.unitPrice.toFixed(0), quantity: i.quantity,
  platformDiscount: i.platformDiscount.toFixed(0), lineTotal: i.lineTotal.toFixed(0), status: i.status,
});

/** Vue client : aucun montant de commission ni coût interne. */
export function customerOrderView(o: FullOrder) {
  return {
    id: o.publicId, number: o.orderNumber, status: o.status, placedAt: o.placedAt.toISOString(), expiresAt: o.expiresAt?.toISOString() ?? null, paymentMethod: o.paymentMethod,
    itemsSubtotal: o.itemsSubtotal.toFixed(0), discount: o.discountTotal.toFixed(0), deliveryFee: o.deliveryFeeTotal.toFixed(0), total: o.grandTotal.toFixed(0), currency: o.currency,
    shippingAddress: o.shippingAddressSnapshot,
    deliveryLines: o.deliveryQuote?.items.map((l) => ({ code: l.code, label: l.label, amount: l.amount.toFixed(0) })) ?? [],
    subOrders: o.subOrders.map((s) => ({ id: s.publicId, number: s.subOrderNumber, status: s.status, store: { name: s.seller.store?.name ?? '', slug: s.seller.store?.slug ?? '' }, items: s.items.map(item) })),
    cancelReason: o.cancelReason,
  };
}

/** Vue vendeur : sa sous-commande uniquement, avec sa commission et son net ; ni coordonnées complètes ni autres vendeurs. */
export function sellerSubOrderView(s: Prisma.SubOrderGetPayload<{ include: { order: true; items: { include: { commissions: true } } } }>) {
  const addr = s.order.shippingAddressSnapshot as { location?: string; zone?: string } | null;
  return {
    id: s.publicId, number: s.subOrderNumber, status: s.status, createdAt: s.createdAt.toISOString(), acceptDeadline: s.sellerAcceptDeadline?.toISOString() ?? null,
    paymentMethod: s.order.paymentMethod, destination: { location: addr?.location ?? null, zone: addr?.zone ?? null },
    itemsSubtotal: s.itemsSubtotal.toFixed(0),
    items: s.items.map((i) => {
      const c = i.commissions.filter((x) => x.entryType === 'INITIAL')[0];
      return { ...item(i as never), commission: c ? { ratePercent: c.ratePercent.toString(), amount: c.commissionAmount.toFixed(0), sellerNet: c.sellerNetAmount.toFixed(0) } : null };
    }),
  };
}

/** Vue administration : tout, y compris commissions et coût logistique estimé. */
export function adminOrderView(o: FullOrder) {
  return {
    ...customerOrderView(o), userId: o.userId.toString(), estimatedDeliveryCost: o.deliveryQuote?.estimatedCost?.toFixed(0) ?? null,
    subOrders: o.subOrders.map((s) => ({
      id: s.publicId, number: s.subOrderNumber, status: s.status, seller: s.seller.publicId, store: s.seller.store?.name ?? '',
      items: s.items.map((i) => ({ ...item(i), commissions: i.commissions.map((c) => ({ type: c.entryType, base: c.baseAmount.toFixed(0), ratePercent: c.ratePercent.toString(), amount: c.commissionAmount.toFixed(0), sellerNet: c.sellerNetAmount.toFixed(0), ruleType: c.ruleType, ruleVersion: c.ruleVersion })) })),
    })),
    history: o.statusHistory.map((h) => ({ from: h.fromStatus, to: h.toStatus, actor: h.actorType, reason: h.reason, at: h.createdAt.toISOString() })),
  };
}
