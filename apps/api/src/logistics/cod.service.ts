import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { isPaymentCaptured, recordPaymentCaptured, type Tx } from '@yianen/commerce';
import { ACCOUNTS, compareRemittance, dec, sum } from '@yianen/domain';
import { discrepancySchema, remitSchema } from '@yianen/validation';
import type { z } from 'zod';
import { PrismaService } from '../infra/prisma.service';

const TERMINAL = ['DELIVERED', 'CLOSED', 'CANCELLED', 'REJECTED_BY_SELLER', 'RETURNED_TO_SELLER'];

/**
 * Espèces du paiement à la livraison : encaissées par le livreur → comptées au hub (remise) → rapprochées par la finance.
 * L'encaissement n'entre au grand livre qu'une fois toute la commande livrée (ou close) et rapprochée :
 * jusque-là, les fonds des vendeurs restent « en attente ».
 */
@Injectable()
export class CodService {
  constructor(private readonly prisma: PrismaService) {}

  /** Remise de caisse d'un livreur : montant compté par encaissement ; tout écart est signalé, jamais masqué. */
  async remit(b: z.output<typeof remitSchema>, actorId: bigint) {
    const agent = await this.prisma.client.deliveryAgent.findFirst({ where: { user: { publicId: b.courierId } } });
    if (!agent) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Livreur introuvable' });
    const rows = await this.prisma.client.cashCollection.findMany({ where: { publicId: { in: b.collections.map((c) => c.id) } } });
    if (rows.length !== b.collections.length || rows.some((r) => r.courierId !== agent.id)) throw new UnprocessableEntityException({ code: 'COLLECTION_INVALID', message: 'Encaissement inconnu ou d’un autre livreur' });
    return this.prisma.client.$transaction(async (tx) => {
      const result: { id: string; status: string; shortfall: string; surplus: string }[] = [];
      for (const c of b.collections) {
        const row = rows.find((r) => r.publicId === c.id)!;
        const cmp = compareRemittance(row.amountCollected.toString(), c.amountRemitted);
        const { count } = await tx.cashCollection.updateMany({
          where: { id: row.id, status: 'COLLECTED' },
          data: { status: cmp.status, amountRemitted: c.amountRemitted, remittedAt: new Date(), remittanceRef: b.reference, remittedBy: actorId },
        });
        if (count !== 1) throw new ConflictException({ code: 'ALREADY_REMITTED', message: `Encaissement ${c.id} déjà remis` });
        result.push({ id: c.id, status: cmp.status, shortfall: cmp.shortfall.toFixed(0), surplus: cmp.surplus.toFixed(0) });
      }
      return { reference: b.reference, collections: result, discrepancies: result.filter((r) => r.status === 'DISCREPANCY').length };
    });
  }

  /** Rapprochement par la finance des remises conformes ; tente ensuite l'encaissement comptable des commandes concernées. */
  async reconcile(ids: string[], actorId: bigint) {
    const rows = await this.prisma.client.cashCollection.findMany({ where: { publicId: { in: ids } }, include: { shipment: true } });
    if (rows.length !== ids.length) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Encaissement introuvable' });
    return this.prisma.client.$transaction(async (tx) => {
      for (const r of rows) {
        const { count } = await tx.cashCollection.updateMany({ where: { id: r.id, status: 'REMITTED' }, data: { status: 'RECONCILED', reconciledBy: actorId, reconciledAt: new Date() } });
        if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: `Encaissement ${r.publicId} non remis ou en écart : à traiter d’abord` });
      }
      return this.captureOrders(tx, [...new Set(rows.map((r) => r.shipment.orderId))], actorId);
    });
  }

  /**
   * Écart de caisse : RECOVERED = le livreur a régularisé (montant remis = montant encaissé) ;
   * WRITE_OFF = manque accepté par la finance, passé en charge (le vendeur n'est jamais pénalisé). Un excédent doit être régularisé.
   */
  async resolveDiscrepancy(publicId: string, b: z.output<typeof discrepancySchema>, actorId: bigint) {
    const r = await this.prisma.client.cashCollection.findUnique({ where: { publicId }, include: { shipment: true } });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Encaissement introuvable' });
    const surplus = dec(r.amountRemitted?.toString() ?? 0).gt(dec(r.amountCollected.toString()));
    if (b.decision === 'WRITE_OFF' && surplus) throw new UnprocessableEntityException({ code: 'SURPLUS_NOT_WRITABLE', message: 'Un excédent de caisse doit être régularisé (restitué), pas passé en perte' });
    return this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.cashCollection.updateMany({
        where: { id: r.id, status: 'DISCREPANCY' },
        data: { status: 'RECONCILED', reconciledBy: actorId, reconciledAt: new Date(), resolutionNote: `${b.decision} : ${b.note}`.slice(0, 500), ...(b.decision === 'RECOVERED' ? { amountRemitted: r.amountCollected } : {}) },
      });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Aucun écart à traiter' });
      return this.captureOrders(tx, [r.shipment.orderId], actorId);
    });
  }

  /** Encaissement comptable des commandes COD entièrement livrées (ou closes) et rapprochées. */
  private async captureOrders(tx: Tx, orderIds: bigint[], actorId: bigint) {
    const captured: string[] = [];
    for (const orderId of orderIds) {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { subOrders: true, shipments: { include: { cashCollections: true } } } });
      if (order.paymentMethod !== 'CASH_ON_DELIVERY' || (await isPaymentCaptured(tx, orderId))) continue;
      if (order.subOrders.some((s) => !TERMINAL.includes(s.status))) continue;
      const cols = order.shipments.flatMap((s) => s.cashCollections);
      if (!cols.length || cols.some((c) => c.status !== 'RECONCILED')) continue;
      const collected = sum(cols.map((c) => c.amountCollected.toString()));
      const loss = sum(cols.map((c) => dec(c.amountCollected.toString()).minus(dec(c.amountRemitted?.toString() ?? c.amountCollected.toString()))));
      await recordPaymentCaptured(tx, orderId, { cashAccount: ACCOUNTS.cashHub, amount: collected, mode: 'COD', lossAmount: loss, actorId });
      await tx.order.update({ where: { id: orderId }, data: { paidAt: new Date() } });
      await tx.payoutEligibility.updateMany({ where: { orderItem: { subOrder: { orderId } } }, data: { paymentReconciled: true } });
      captured.push(order.publicId);
    }
    return { capturedOrders: captured };
  }
}
