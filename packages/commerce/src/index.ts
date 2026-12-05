// Tests : couverts par les tests e2e de l'API (orders.e2e-spec) et du worker (orders-maintenance.e2e-spec).
import { deriveOrderStatus, DomainError, nextSubOrderStatus, type SubOrderAction, type SubOrderStatus } from '@yianen/domain';
import type { ActorType, Prisma, PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';

export type Tx = Prisma.TransactionClient;

export async function emit(tx: Tx, aggregateType: string, aggregateId: string, eventType: string, payload: Record<string, unknown> = {}) {
  await tx.outboxEvent.create({ data: { eventId: ulid(), aggregateType, aggregateId, eventType, payload: payload as Prisma.InputJsonValue } });
}

export async function history(tx: Tx, ref: { orderId?: bigint; subOrderId?: bigint }, from: string | null, to: string, actorType: ActorType, actorId: bigint | null, reason?: string | null) {
  await tx.orderStatusHistory.create({ data: { orderId: ref.orderId ?? null, subOrderId: ref.subOrderId ?? null, fromStatus: from, toStatus: to, actorType, actorId, reason: reason ?? null } });
}

/** Libère les réservations actives (commande non payée qui expire ou est annulée) : `reserved` diminue, `on_hand` est inchangé. */
export async function releaseReservations(tx: Tx, orderItemIds: bigint[], status: 'RELEASED' | 'EXPIRED', actorId: bigint | null): Promise<Set<string>> {
  const products = new Set<string>();
  const reservations = await tx.stockReservation.findMany({ where: { orderItemId: { in: orderItemIds }, status: 'ACTIVE' }, include: { orderItem: { include: { product: true } } }, orderBy: { inventoryId: 'asc' } });
  for (const r of reservations) {
    const { count } = await tx.stockReservation.updateMany({ where: { id: r.id, status: 'ACTIVE' }, data: { status } });
    if (count !== 1) continue; // déjà traitée par un autre processus
    await tx.$executeRaw`UPDATE inventory SET reserved = reserved - ${r.quantity} WHERE id = ${r.inventoryId}`;
    await tx.stockMovement.create({ data: { inventoryId: r.inventoryId, type: 'RELEASE', quantity: r.quantity, reason: status === 'EXPIRED' ? 'Commande expirée' : 'Commande annulée', refType: 'order_item', refId: r.orderItemId, actorId } });
    products.add(r.orderItem.product.publicId);
  }
  return products;
}

/** Remet en stock les articles d'une sous-commande confirmée puis annulée (le stock avait été consommé). */
export async function restockSubOrder(tx: Tx, subOrderId: bigint, actorId: bigint | null, reason: string, restock = true): Promise<Set<string>> {
  const products = new Set<string>();
  const items = await tx.orderItem.findMany({ where: { subOrderId, status: 'ACTIVE' }, include: { reservation: true, product: true } });
  for (const it of items) {
    if (it.reservation?.status === 'ACTIVE') {
      for (const p of await releaseReservations(tx, [it.id], 'RELEASED', actorId)) products.add(p);
    } else if (it.reservation?.status === 'CONSUMED' && restock) {
      await tx.$executeRaw`UPDATE inventory SET on_hand = on_hand + ${it.quantity} WHERE id = ${it.reservation.inventoryId}`;
      await tx.stockMovement.create({ data: { inventoryId: it.reservation.inventoryId, type: 'RETURN', quantity: it.quantity, reason, refType: 'order_item', refId: it.id, actorId } });
      await tx.product.update({ where: { id: it.productId }, data: { salesCount: { decrement: it.quantity } } });
      products.add(it.product.publicId);
    }
    await tx.orderItem.update({ where: { id: it.id }, data: { status: 'CANCELLED' } });
  }
  return products;
}

/** Met à jour le statut agrégé d'une commande confirmée. */
export async function refreshOrderStatus(tx: Tx, orderId: bigint, actorType: ActorType, actorId: bigint | null) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { subOrders: true } });
  if (['PENDING_PAYMENT', 'PAYMENT_FAILED', 'EXPIRED'].includes(order.status)) return order.status;
  const next = deriveOrderStatus(order.subOrders.map((s) => s.status as SubOrderStatus));
  if (next !== order.status) {
    await tx.order.update({ where: { id: orderId }, data: { status: next, ...(next === 'CANCELLED' ? { cancelledAt: new Date() } : {}) } });
    await history(tx, { orderId }, order.status, next, actorType, actorId);
    await emit(tx, 'order', order.publicId, `order.${next.toLowerCase()}`);
  }
  return next;
}

/** Annule le coupon utilisé par une commande qui n'aboutit pas (le quota d'utilisation est rendu). */
async function releaseCoupon(tx: Tx, orderId: bigint) {
  const red = await tx.couponRedemption.findUnique({ where: { orderId } });
  if (!red) return;
  await tx.couponRedemption.delete({ where: { id: red.id } });
  await tx.coupon.update({ where: { id: red.couponId }, data: { usedCount: { decrement: 1 } } });
}

/**
 * Fin d'une commande NON payée (expiration ou annulation) : réservations libérées, sous-commandes annulées, coupon rendu.
 * Mise à jour conditionnelle du statut : sans effet si la commande a été payée entre-temps.
 */
export async function closeUnpaidOrder(tx: Tx, orderId: bigint, to: 'EXPIRED' | 'CANCELLED', actorType: ActorType, actorId: bigint | null, reason: string): Promise<boolean> {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { subOrders: { include: { items: true } } } });
  const { count } = await tx.order.updateMany({ where: { id: orderId, status: 'PENDING_PAYMENT' }, data: { status: to, cancelledAt: new Date(), cancelReason: reason } });
  if (count !== 1) return false;
  await history(tx, { orderId }, 'PENDING_PAYMENT', to, actorType, actorId, reason);
  const itemIds = order.subOrders.flatMap((s) => s.items.map((i) => i.id));
  const products = await releaseReservations(tx, itemIds, to === 'EXPIRED' ? 'EXPIRED' : 'RELEASED', actorId);
  await tx.orderItem.updateMany({ where: { id: { in: itemIds } }, data: { status: 'CANCELLED' } });
  for (const s of order.subOrders) {
    await tx.subOrder.update({ where: { id: s.id }, data: { status: 'CANCELLED' } });
    await history(tx, { subOrderId: s.id }, s.status, 'CANCELLED', actorType, actorId, reason);
  }
  await releaseCoupon(tx, orderId);
  await emit(tx, 'order', order.publicId, `order.${to.toLowerCase()}`, { reason });
  for (const p of products) await emit(tx, 'product', p, 'product.stock_changed');
  return true;
}

/** Tâche périodique : commandes non payées dont le délai est dépassé. Verrou SKIP LOCKED : plusieurs workers possibles. */
export async function expireDueOrders(prisma: PrismaClient, now = new Date(), limit = 100): Promise<number> {
  let done = 0;
  const due = await prisma.order.findMany({ where: { status: 'PENDING_PAYMENT', expiresAt: { lte: now } }, select: { id: true }, take: limit, orderBy: { expiresAt: 'asc' } });
  for (const { id } of due) {
    const ok = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM orders WHERE id = ${id} AND status = 'PENDING_PAYMENT' FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return false;
      return closeUnpaidOrder(tx, id, 'EXPIRED', 'SYSTEM', null, 'Délai de paiement dépassé');
    });
    if (ok) done++;
  }
  return done;
}

/** Annulation d'une sous-commande confirmée (vendeur qui refuse, délai d'acceptation dépassé, annulation client ou admin). */
/**
 * Fin d'une sous-commande confirmée sans livraison. `restock` = false quand la marchandise ne revient pas en stock
 * vendable (contrôle qualité refusé : l'article défectueux est rendu au vendeur hors stock).
 */
export async function cancelConfirmedSubOrder(tx: Tx, subOrderId: bigint, fromStatuses: string[], to: 'CANCELLED' | 'REJECTED_BY_SELLER' | 'RETURNED_TO_SELLER', actorType: ActorType, actorId: bigint | null, reason: string, restock = true): Promise<boolean> {
  const sub = await tx.subOrder.findUniqueOrThrow({ where: { id: subOrderId }, include: { order: true } });
  const { count } = await tx.subOrder.updateMany({ where: { id: subOrderId, status: { in: fromStatuses as never } }, data: { status: to } });
  if (count !== 1) return false;
  await history(tx, { subOrderId }, sub.status, to, actorType, actorId, reason);
  // Collecte prévue devenue sans objet
  const open = await tx.pickupRequest.findMany({ where: { subOrderId, status: { in: ['REQUESTED', 'SCHEDULED', 'ASSIGNED', 'FAILED'] } }, select: { id: true } });
  if (open.length) {
    await tx.pickupRequest.updateMany({ where: { id: { in: open.map((p) => p.id) } }, data: { status: 'CANCELLED' } });
    await tx.deliveryAssignment.updateMany({ where: { pickupRequestId: { in: open.map((p) => p.id) }, status: 'PENDING' }, data: { status: 'SKIPPED' } });
  }
  const products = await restockSubOrder(tx, subOrderId, actorId, reason, restock);
  // Le remboursement des sous-commandes déjà payées est déclenché par cet événement (Phase 9)
  const event = { REJECTED_BY_SELLER: 'sub_order.rejected', CANCELLED: 'sub_order.cancelled', RETURNED_TO_SELLER: 'sub_order.returned_to_seller' }[to];
  await emit(tx, 'sub_order', sub.publicId, event, { reason, orderId: sub.order.publicId, paid: !!sub.order.paidAt });
  for (const p of products) await emit(tx, 'product', p, 'product.stock_changed');
  await refreshOrderStatus(tx, sub.orderId, actorType, actorId);
  return true;
}

/** Tâche périodique : sous-commandes non acceptées par le vendeur dans le délai paramétré. */
export async function cancelOverdueSubOrders(prisma: PrismaClient, now = new Date(), limit = 100): Promise<number> {
  let done = 0;
  const due = await prisma.subOrder.findMany({ where: { status: 'PENDING_SELLER', sellerAcceptDeadline: { lte: now } }, select: { id: true }, take: limit });
  for (const { id } of due) {
    const ok = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM sub_orders WHERE id = ${id} AND status = 'PENDING_SELLER' FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return false;
      return cancelConfirmedSubOrder(tx, id, ['PENDING_SELLER'], 'CANCELLED', 'SYSTEM', null, 'Non acceptée par le vendeur dans le délai');
    });
    if (ok) done++;
  }
  return done;
}

/**
 * Confirmation d'une commande : paiement vérifié côté serveur (Phase 9) ou paiement à la livraison accepté.
 * Les réservations deviennent des sorties de stock définitives ; chaque sous-commande passe chez son vendeur.
 * Mise à jour conditionnelle : sans effet si la commande n'est plus en attente (expirée, annulée, déjà confirmée).
 */
export async function confirmOrder(tx: Tx, orderId: bigint, opts: { paid: boolean; acceptDeadlineHours: number | null; actorType: ActorType; actorId: bigint | null; now?: Date }): Promise<boolean> {
  const now = opts.now ?? new Date();
  const { count } = await tx.order.updateMany({ where: { id: orderId, status: 'PENDING_PAYMENT' }, data: { status: 'PROCESSING', expiresAt: null, ...(opts.paid ? { paidAt: now } : {}) } });
  if (count !== 1) return false;
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { subOrders: { include: { items: { include: { reservation: true, product: true } }, seller: true } } } });
  await history(tx, { orderId }, 'PENDING_PAYMENT', 'PROCESSING', opts.actorType, opts.actorId, opts.paid ? 'Paiement confirmé' : 'Paiement à la livraison');
  const items = order.subOrders.flatMap((s) => s.items).sort((a, b) => Number((a.reservation?.inventoryId ?? 0n) - (b.reservation?.inventoryId ?? 0n)));
  const products = new Set<string>();
  for (const it of items) {
    const r = it.reservation;
    if (!r) throw new Error(`Article ${it.publicId} sans réservation`);
    const upd = await tx.stockReservation.updateMany({ where: { id: r.id, status: 'ACTIVE' }, data: { status: 'CONSUMED' } });
    if (upd.count !== 1) throw new Error(`Réservation ${r.id} non active : confirmation impossible`);
    await tx.$executeRaw`UPDATE inventory SET on_hand = on_hand - ${r.quantity}, reserved = reserved - ${r.quantity} WHERE id = ${r.inventoryId}`;
    await tx.stockMovement.create({ data: { inventoryId: r.inventoryId, type: 'CONSUME', quantity: -r.quantity, reason: 'Commande confirmée', refType: 'order_item', refId: it.id, actorId: opts.actorId } });
    await tx.product.update({ where: { id: it.productId }, data: { salesCount: { increment: it.quantity } } });
    products.add(it.product.publicId);
  }
  const deadline = opts.acceptDeadlineHours ? new Date(now.getTime() + opts.acceptDeadlineHours * 3_600_000) : null;
  for (const s of order.subOrders) {
    await tx.subOrder.update({ where: { id: s.id }, data: { status: 'PENDING_SELLER', sellerAcceptDeadline: deadline } });
    await history(tx, { subOrderId: s.id }, s.status, 'PENDING_SELLER', opts.actorType, opts.actorId);
    await emit(tx, 'sub_order', s.publicId, 'sub_order.pending_seller', { orderId: order.publicId, sellerId: s.seller.publicId, deadline: deadline?.toISOString() ?? null });
  }
  await emit(tx, 'order', order.publicId, 'order.confirmed', { paymentMethod: order.paymentMethod, paid: opts.paid });
  for (const p of products) await emit(tx, 'product', p, 'product.stock_changed');
  return true;
}
/**
 * Transition d'une sous-commande validée par le domaine, appliquée de façon conditionnelle (aucune course possible),
 * historisée, publiée (outbox) ; le statut de la commande est recalculé.
 */
export async function transitionSubOrder(tx: Tx, subOrderId: bigint, action: SubOrderAction, actorType: ActorType, actorId: bigint | null, reason?: string | null, extra: Prisma.SubOrderUpdateManyMutationInput = {}) {
  const sub = await tx.subOrder.findUniqueOrThrow({ where: { id: subOrderId }, include: { order: true } });
  const to = nextSubOrderStatus(sub.status as SubOrderStatus, action, reason);
  const { count } = await tx.subOrder.updateMany({ where: { id: subOrderId, status: sub.status, version: sub.version }, data: { ...extra, status: to, version: { increment: 1 } } });
  if (count !== 1) throw new DomainError('CONCURRENT_UPDATE', 'La sous-commande a été modifiée entre-temps');
  await history(tx, { subOrderId }, sub.status, to, actorType, actorId, reason ?? null);
  await emit(tx, 'sub_order', sub.publicId, `sub_order.${to.toLowerCase()}`, { orderId: sub.order.publicId, ...(reason ? { reason } : {}) });
  await refreshOrderStatus(tx, sub.orderId, actorType, actorId);
  return to;
}

export * from './finance';
