import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { createHold, emit, FinanceError, releaseHold, type Tx } from '@yianen/commerce';
import { sum } from '@yianen/domain';
import { disputeDecisionSchema, disputeOpenSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { PrismaService } from '../infra/prisma.service';
import { SettingsService } from '../platform/settings.service';

const OPEN_STATUSES = ['OPEN', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'UNDER_REVIEW'] as const;
export const REASON_LABELS: Record<string, string> = {
  NOT_AS_DESCRIBED: 'Non conforme à la description', DAMAGED: 'Article endommagé', MISSING_ITEMS: 'Articles manquants',
  WRONG_ITEM: 'Mauvais article', COUNTERFEIT: 'Contrefaçon suspectée', OTHER: 'Autre',
};

const include = {
  order: { select: { publicId: true, orderNumber: true, userId: true } },
  subOrder: { include: { seller: { include: { store: true } }, items: true } },
  conversation: { include: { messages: { include: { sender: { select: { publicId: true, firstName: true } } }, orderBy: { id: 'asc' as const } }, participants: true } },
  hold: true,
} as const;

/**
 * Litiges après livraison : le client ouvre, les fonds du vendeur sur la sous-commande sont bloqués,
 * client, vendeur et support échangent, puis le support tranche (`disputes:decide`).
 * En faveur du vendeur : les fonds sont libérés. En faveur du client : les fonds restent bloqués jusqu'au remboursement (Phase 9).
 */
@Injectable()
export class DisputesService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService) {}

  async open(userId: bigint, orderPublicId: string, b: z.output<typeof disputeOpenSchema>) {
    const windowDays = await this.settings.require<number>('disputes.open_window_days');
    const order = await this.prisma.client.order.findFirst({ where: { publicId: orderPublicId, userId } });
    if (!order) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    const sub = await this.prisma.client.subOrder.findFirst({ where: { publicId: b.subOrderId, orderId: order.id }, include: { items: { where: { status: 'ACTIVE' } }, seller: true } });
    if (!sub) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Sous-commande introuvable' });
    if (sub.status !== 'DELIVERED' || !sub.deliveredConfirmedAt) throw new UnprocessableEntityException({ code: 'NOT_DELIVERED', message: 'Un litige ne peut être ouvert qu’après la livraison' });
    if (Date.now() - sub.deliveredConfirmedAt.getTime() > windowDays * 86_400_000) throw new UnprocessableEntityException({ code: 'DISPUTE_WINDOW_CLOSED', message: `Délai de ${windowDays} jours après la livraison dépassé` });
    return this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sub_orders WHERE id = ${sub.id} FOR UPDATE`;
      if (await tx.dispute.count({ where: { subOrderId: sub.id, status: { in: [...OPEN_STATUSES] } } })) throw new ConflictException({ code: 'DISPUTE_ALREADY_OPEN', message: 'Un litige est déjà en cours pour cette boutique' });
      const conversation = await tx.conversation.create({
        data: {
          publicId: ulid(), type: 'DISPUTE', orderId: order.id, subject: `Litige ${sub.subOrderNumber} — ${REASON_LABELS[b.reason]}`,
          participants: { create: [{ userId, role: 'CUSTOMER' }, { userId: sub.seller.userId, role: 'SELLER' }] },
          messages: { create: { senderId: userId, body: b.description } },
        },
      });
      // Fonds du vendeur bloqués ligne par ligne (dans la limite de ce qui n'est pas déjà retenu ou reversé)
      let firstHold: bigint | null = null;
      let unblocked = false;
      for (const it of sub.items) {
        const net = sum((await tx.orderItemCommission.findMany({ where: { orderItemId: it.id } })).map((c) => c.sellerNetAmount.toString()));
        const held = sum((await tx.payoutHold.findMany({ where: { orderItemId: it.id, status: 'ACTIVE' } })).map((h) => h.amount.toString()));
        const amount = net.minus(held);
        if (amount.lte(0)) continue;
        try {
          const h = await this.holdInSavepoint(tx, { orderItemId: it.id, amount: amount.toFixed(0), reasonType: 'DISPUTE', reasonText: `Litige ${sub.subOrderNumber}`, createdBy: userId });
          firstHold ??= h.id;
        } catch (e) {
          if (!(e instanceof FinanceError)) throw e;
          unblocked = true; // fonds déjà reversés : la régularisation passera par une dette vendeur
        }
      }
      const d = await tx.dispute.create({
        data: {
          publicId: ulid(), orderId: order.id, subOrderId: sub.id, openedBy: userId, openedByType: 'CUSTOMER', reason: b.reason,
          description: unblocked ? `${b.description}\n\n[Fonds déjà reversés pour une partie : régularisation par dette vendeur si le client obtient gain de cause]` : b.description,
          status: 'AWAITING_SELLER', amountInDispute: sum(sub.items.map((i) => i.lineTotal.toString())).toFixed(2), holdId: firstHold, conversationId: conversation.id,
        },
      });
      await emit(tx, 'dispute', d.publicId, 'dispute.opened', { orderId: order.publicId, subOrderId: sub.publicId, sellerId: sub.seller.publicId });
      return d.publicId;
    });
  }

  /** Une retenue impossible (fonds reversés) ne doit pas annuler l'ouverture du litige : elle est isolée dans un point de sauvegarde. */
  private async holdInSavepoint(tx: Tx, input: Parameters<typeof createHold>[1]) {
    await tx.$executeRawUnsafe('SAVEPOINT dispute_hold');
    try {
      const h = await createHold(tx, input);
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT dispute_hold');
      return h;
    } catch (e) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dispute_hold');
      throw e;
    }
  }

  async get(publicId: string, scope: { userId?: bigint; sellerId?: bigint }) {
    const d = await this.prisma.client.dispute.findUnique({ where: { publicId }, include });
    if (!d) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Litige introuvable' });
    if (scope.userId !== undefined && d.order.userId !== scope.userId) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Litige introuvable' });
    if (scope.sellerId !== undefined && d.subOrder?.sellerId !== scope.sellerId) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Litige introuvable' });
    return d;
  }

  view(d: Awaited<ReturnType<DisputesService['get']>>, audience: 'CUSTOMER' | 'SELLER' | 'AGENT') {
    const roleOf = (userId: bigint) => d.conversation?.participants.find((p) => p.userId === userId)?.role ?? 'AGENT';
    return {
      id: d.publicId, status: d.status, reason: d.reason, reasonLabel: REASON_LABELS[d.reason] ?? d.reason, amountInDispute: d.amountInDispute.toFixed(0),
      order: d.order.orderNumber, orderId: d.order.publicId, subOrder: d.subOrder?.subOrderNumber ?? null, store: d.subOrder?.seller.store?.name ?? null,
      items: d.subOrder?.items.map((i) => ({ title: i.titleSnapshot, quantity: i.quantity, lineTotal: i.lineTotal.toFixed(0) })) ?? [],
      resolution: d.resolution, createdAt: d.createdAt.toISOString(), closedAt: d.closedAt?.toISOString() ?? null,
      fundsHeld: audience === 'CUSTOMER' ? undefined : !!d.holdId,
      messages: d.conversation?.messages.map((m) => ({ from: roleOf(m.senderId), author: audience === 'AGENT' || roleOf(m.senderId) !== 'AGENT' ? m.sender.firstName : 'Support YIANEN', body: m.body, at: m.createdAt.toISOString() })) ?? [],
    };
  }

  /** Message dans le litige ; le statut indique qui doit répondre. */
  async message(publicId: string, actor: { userId: bigint; role: 'CUSTOMER' | 'SELLER' | 'AGENT'; sellerId?: bigint }, body: string) {
    const d = await this.get(publicId, actor.role === 'CUSTOMER' ? { userId: actor.userId } : actor.role === 'SELLER' ? { sellerId: actor.sellerId } : {});
    if (!(OPEN_STATUSES as readonly string[]).includes(d.status)) throw new ConflictException({ code: 'DISPUTE_CLOSED', message: 'Litige clos' });
    const next = actor.role === 'CUSTOMER' ? 'AWAITING_SELLER' : actor.role === 'SELLER' ? 'UNDER_REVIEW' : 'UNDER_REVIEW';
    await this.prisma.client.$transaction(async (tx) => {
      if (actor.role === 'AGENT' && !d.conversation!.participants.some((p) => p.userId === actor.userId)) {
        await tx.conversationParticipant.create({ data: { conversationId: d.conversationId!, userId: actor.userId, role: 'AGENT' } });
      }
      await tx.message.create({ data: { conversationId: d.conversationId!, senderId: actor.userId, body } });
      await tx.dispute.update({ where: { id: d.id }, data: { status: next } });
      await emit(tx, 'dispute', d.publicId, 'dispute.message', { from: actor.role });
    });
  }

  /** Décision du support : en faveur du vendeur, les retenues du litige sont levées ; sinon elles restent jusqu'au remboursement. */
  async decide(publicId: string, actorId: bigint, b: z.output<typeof disputeDecisionSchema>) {
    const d = await this.get(publicId, {});
    return this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.dispute.updateMany({
        where: { id: d.id, status: { in: [...OPEN_STATUSES] } },
        data: { status: b.outcome === 'SELLER' ? 'RESOLVED_SELLER' : 'RESOLVED_CUSTOMER', resolution: b.resolution, decidedBy: actorId, closedAt: new Date() },
      });
      if (count !== 1) throw new ConflictException({ code: 'DISPUTE_CLOSED', message: 'Litige déjà tranché' });
      if (b.outcome === 'SELLER' && d.subOrderId) {
        const holds = await tx.payoutHold.findMany({ where: { subOrderId: d.subOrderId, reasonType: 'DISPUTE', status: 'ACTIVE' } });
        for (const h of holds) await releaseHold(tx, h.publicId, actorId, `Litige tranché en faveur du vendeur : ${b.resolution}`.slice(0, 255));
      }
      await emit(tx, 'dispute', d.publicId, 'dispute.decided', { outcome: b.outcome, orderId: d.order.publicId, refundRequired: b.outcome === 'CUSTOMER' });
      return { status: b.outcome === 'SELLER' ? 'RESOLVED_SELLER' : 'RESOLVED_CUSTOMER' };
    });
  }

}
