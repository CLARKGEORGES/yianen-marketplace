import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { cancelConfirmedSubOrder, closeUnpaidOrder, emit, history, refreshOrderStatus } from '@yianen/commerce';
import type { ActorType } from '@yianen/database';
import { DomainError, nextSubOrderStatus, type SubOrderAction, type SubOrderStatus } from '@yianen/domain';
import { PrismaService } from '../infra/prisma.service';
import { createPickupRequest } from '../logistics/logistics-shared';

const ACTIONS: Record<'accept' | 'reject' | 'preparing' | 'ready', SubOrderAction> = { accept: 'ACCEPT', reject: 'REJECT', preparing: 'START_PREPARING', ready: 'READY_FOR_PICKUP' };
/** Le client peut annuler tant que le vendeur n'a pas accepté ; l'administration jusqu'à la remise au livreur. */
const CUSTOMER_CANCELLABLE: SubOrderStatus[] = ['PENDING_SELLER'];
const ADMIN_CANCELLABLE: SubOrderStatus[] = ['PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'];

const http = (e: unknown) => {
  if (e instanceof DomainError) return e.code === 'INVALID_TRANSITION' ? new ConflictException({ code: e.code, message: e.message }) : new UnprocessableEntityException({ code: e.code, message: e.message });
  return e;
};

@Injectable()
export class OrderLifecycleService {
  constructor(private readonly prisma: PrismaService) {}

  /** Annulation d'une commande : non payée → close ; confirmée → sous-commandes encore annulables (remboursement en Phase 9). */
  async cancelOrder(orderPublicId: string, scope: { userId?: bigint }, actorType: ActorType, actorId: bigint, reason: string) {
    const order = await this.prisma.client.order.findFirst({ where: { publicId: orderPublicId, ...(scope.userId ? { userId: scope.userId } : {}) }, include: { subOrders: true } });
    if (!order) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    const allowed = actorType === 'CUSTOMER' ? CUSTOMER_CANCELLABLE : ADMIN_CANCELLABLE;
    const cancelled = await this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      const fresh = await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: { subOrders: true } });
      if (fresh.status === 'PENDING_PAYMENT') return (await closeUnpaidOrder(tx, order.id, 'CANCELLED', actorType, actorId, reason)) ? fresh.subOrders.length : 0;
      let n = 0;
      for (const s of fresh.subOrders) {
        if (!allowed.includes(s.status as SubOrderStatus)) continue;
        if (await cancelConfirmedSubOrder(tx, s.id, allowed, 'CANCELLED', actorType, actorId, reason)) n++;
      }
      return n;
    });
    if (cancelled === 0) throw new ConflictException({ code: 'NOT_CANCELLABLE', message: 'Cette commande ne peut plus être annulée' });
    return { cancelledSubOrders: cancelled };
  }

  /** Actions du vendeur sur SA sous-commande ; les transitions sont celles du domaine, contrôlées de façon atomique. */
  async sellerAction(sellerId: bigint, subPublicId: string, action: keyof typeof ACTIONS, actorId: bigint, reason?: string) {
    const sub = await this.prisma.client.subOrder.findFirst({ where: { publicId: subPublicId, sellerId }, include: { order: true } });
    if (!sub) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    let to: SubOrderStatus;
    try {
      to = nextSubOrderStatus(sub.status as SubOrderStatus, ACTIONS[action], reason);
    } catch (e) {
      throw http(e);
    }
    await this.prisma.client.$transaction(async (tx) => {
      if (to === 'REJECTED_BY_SELLER') {
        if (!(await cancelConfirmedSubOrder(tx, sub.id, [sub.status], 'REJECTED_BY_SELLER', 'SELLER', actorId, reason!))) throw new ConflictException({ code: 'CONCURRENT_UPDATE', message: 'La commande a été modifiée entre-temps' });
        return;
      }
      const now = new Date();
      const { count } = await tx.subOrder.updateMany({
        where: { id: sub.id, status: sub.status, version: sub.version },
        data: { status: to, version: { increment: 1 }, ...(to === 'ACCEPTED' ? { acceptedAt: now, sellerAcceptDeadline: null } : {}), ...(to === 'READY_FOR_PICKUP' ? { readyAt: now } : {}) },
      });
      if (count !== 1) throw new ConflictException({ code: 'CONCURRENT_UPDATE', message: 'La commande a été modifiée entre-temps' });
      await history(tx, { subOrderId: sub.id }, sub.status, to, 'SELLER', actorId, reason ?? null);
      if (to === 'READY_FOR_PICKUP') await createPickupRequest(tx, sub.id);
      await emit(tx, 'sub_order', sub.publicId, `sub_order.${to.toLowerCase()}`, { orderId: sub.order.publicId });
      await refreshOrderStatus(tx, sub.orderId, 'SELLER', actorId);
    });
    return { status: to };
  }

  async adminCancelSubOrder(subPublicId: string, actorId: bigint, reason: string) {
    const sub = await this.prisma.client.subOrder.findUnique({ where: { publicId: subPublicId }, include: { order: true } });
    if (!sub) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Sous-commande introuvable' });
    if (sub.order.status === 'PENDING_PAYMENT') return this.cancelOrder(sub.order.publicId, {}, 'ADMIN', actorId, reason);
    const ok = await this.prisma.client.$transaction((tx) => cancelConfirmedSubOrder(tx, sub.id, ADMIN_CANCELLABLE, 'CANCELLED', 'ADMIN', actorId, reason));
    if (!ok) throw new ConflictException({ code: 'NOT_CANCELLABLE', message: 'Cette sous-commande ne peut plus être annulée' });
    return { cancelledSubOrders: 1 };
  }
}
