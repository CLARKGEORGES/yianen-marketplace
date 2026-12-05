import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { cancelConfirmedSubOrder, transitionSubOrder, type Tx } from '@yianen/commerce';
import { Prisma } from '@yianen/database';
import {
  billableWeightKg, codAmountForShipment, DomainError, generateTrackingNumber, nextShipmentStatus, validatePacking, volumetricWeightKg,
  type ShipmentStatus,
} from '@yianen/domain';
import { packSchema, pickupScheduleSchema, qcSchema, routeCreateSchema } from '@yianen/validation';
import { randomInt } from 'node:crypto';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { PrismaService } from '../infra/prisma.service';
import { SettingsService } from '../platform/settings.service';
import { track } from './logistics-shared';

export const domainHttp = (e: unknown) => {
  if (e instanceof DomainError) {
    if (e.code === 'INVALID_TRANSITION' || e.code === 'CONCURRENT_UPDATE') return new ConflictException({ code: e.code, message: e.message });
    return new UnprocessableEntityException({ code: e.code, message: e.message });
  }
  return e;
};
export async function domainCall<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { throw domainHttp(e); }
}

const OPEN_PICKUP = ['REQUESTED', 'SCHEDULED', 'FAILED'] as const;

/**
 * Opérations du hub : collectes, réception, contrôle qualité, emballage (consolidation), tournées, retours.
 * Toutes les transitions passent par le domaine et des mises à jour conditionnelles.
 */
@Injectable()
export class LogisticsService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService) {}

  async schedulePickup(publicId: string, w: z.output<typeof pickupScheduleSchema>) {
    const p = await this.prisma.client.pickupRequest.findUnique({ where: { publicId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Collecte introuvable' });
    const { count } = await this.prisma.client.pickupRequest.updateMany({ where: { id: p.id, status: { in: [...OPEN_PICKUP] } }, data: { status: 'SCHEDULED', windowStart: w.windowStart, windowEnd: w.windowEnd } });
    if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Collecte déjà affectée ou terminée' });
  }

  /** Arrivée au hub d'une collecte effectuée. */
  async receiveAtHub(subPublicId: string, actorId: bigint) {
    const sub = await this.prisma.client.subOrder.findUnique({ where: { publicId: subPublicId } });
    if (!sub) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Sous-commande introuvable' });
    await domainCall(() => this.prisma.client.$transaction((tx) => transitionSubOrder(tx, sub.id, 'RECEIVE_AT_HUB', 'ADMIN', actorId, null)));
  }

  /** Contrôle qualité article par article : tout conforme → QC_PASSED ; sinon QC_FAILED avec les motifs. */
  async qualityCheck(subPublicId: string, b: z.output<typeof qcSchema>, actorId: bigint) {
    const sub = await this.prisma.client.subOrder.findUnique({ where: { publicId: subPublicId }, include: { items: { where: { status: 'ACTIVE' } }, pickupRequests: { where: { status: 'PICKED_UP' } } } });
    if (!sub) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Sous-commande introuvable' });
    const pickup = sub.pickupRequests[0];
    const byPublic = new Map(sub.items.map((i) => [i.publicId, i]));
    if (b.items.length !== sub.items.length || b.items.some((i) => !byPublic.has(i.orderItemId))) {
      throw new UnprocessableEntityException({ code: 'QC_INCOMPLETE', message: 'Chaque article de la sous-commande doit être contrôlé une fois' });
    }
    const failed = b.items.filter((i) => i.status === 'FAILED');
    return domainCall(() => this.prisma.client.$transaction(async (tx) => {
      if (pickup) {
        for (const i of b.items) {
          await tx.pickupItem.updateMany({ where: { pickupRequestId: pickup.id, orderItemId: byPublic.get(i.orderItemId)!.id }, data: { qcStatus: i.status, qcNote: i.note ?? null } });
        }
      }
      const reason = failed.length ? failed.map((f) => `${byPublic.get(f.orderItemId)!.titleSnapshot} : ${f.note}`).join(' ; ').slice(0, 480) : null;
      return transitionSubOrder(tx, sub.id, failed.length ? 'QC_FAIL' : 'QC_PASS', 'ADMIN', actorId, reason);
    }));
  }

  /** Contrôle refusé : la sous-commande est annulée ; l'article non conforme repart chez le vendeur, hors stock vendable. */
  async resolveQcFailure(subPublicId: string, actorId: bigint, reason: string) {
    const sub = await this.prisma.client.subOrder.findUnique({ where: { publicId: subPublicId } });
    if (!sub) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Sous-commande introuvable' });
    const ok = await this.prisma.client.$transaction((tx) => cancelConfirmedSubOrder(tx, sub.id, ['QC_FAILED'], 'CANCELLED', 'ADMIN', actorId, reason, false));
    if (!ok) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Seule une sous-commande refusée au contrôle peut être clôturée ainsi' });
  }

  /** Commandes dont au moins une sous-commande contrôlée attend son emballage. */
  async readyToPack() {
    const subs = await this.prisma.client.subOrder.findMany({
      where: { status: 'QC_PASSED', items: { some: { status: 'ACTIVE', shipmentItems: { none: {} } } } },
      include: { order: { include: { subOrders: { select: { status: true } } } }, seller: { include: { store: true } }, items: { where: { status: 'ACTIVE' } } }, orderBy: { updatedAt: 'asc' }, take: 200,
    });
    const orders = new Map<string, { orderId: string; number: string; waitingFor: number; subOrders: unknown[] }>();
    for (const s of subs) {
      const o = orders.get(s.order.publicId) ?? {
        orderId: s.order.publicId, number: s.order.orderNumber, subOrders: [],
        waitingFor: s.order.subOrders.filter((x) => ['PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'PICKED_UP', 'AT_HUB', 'QC_FAILED'].includes(x.status)).length,
      };
      o.subOrders.push({ id: s.publicId, number: s.subOrderNumber, store: s.seller.store?.name ?? '', items: s.items.map((i) => ({ id: i.publicId, title: i.titleSnapshot, quantity: i.quantity, weightKg: i.weightKgSnapshot.toString(), dims: i.dimsSnapshot })) });
      orders.set(s.order.publicId, o);
    }
    return [...orders.values()];
  }

  /**
   * Emballage au hub : les sous-commandes contrôlées d'une commande sont regroupées en un envoi (consolidation),
   * chaque article placé exactement une fois. Sans `partial`, on attend que toutes les sous-commandes en cours soient au hub.
   */
  async pack(orderPublicId: string, b: z.output<typeof packSchema>, actorId: bigint) {
    const order = await this.prisma.client.order.findUnique({ where: { publicId: orderPublicId }, include: { subOrders: { include: { items: { where: { status: 'ACTIVE' }, include: { shipmentItems: true } } } } } });
    if (!order) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    const hub = await this.prisma.client.warehouse.findUnique({ where: { code: b.hubCode } });
    if (!hub || hub.type !== 'YIANEN_HUB' || !hub.isActive) throw new UnprocessableEntityException({ code: 'HUB_INVALID', message: 'Hub inconnu ou inactif' });
    const ready = order.subOrders.filter((s) => s.status === 'QC_PASSED' && s.items.some((i) => i.shipmentItems.length === 0));
    if (!ready.length) throw new ConflictException({ code: 'NOTHING_TO_PACK', message: 'Aucune sous-commande contrôlée à emballer' });
    const inFlight = order.subOrders.filter((s) => ['PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'PICKED_UP', 'AT_HUB', 'QC_FAILED'].includes(s.status));
    if (inFlight.length && !b.partial) throw new ConflictException({ code: 'CONSOLIDATION_PENDING', message: `${inFlight.length} sous-commande(s) pas encore contrôlée(s) : attendre ou emballer partiellement` });

    const items = ready.flatMap((s) => s.items);
    const byPublic = new Map(items.map((i) => [i.publicId, i]));
    try {
      validatePacking(items.map((i) => ({ orderItemId: i.publicId, quantity: i.quantity })), b.packages);
    } catch (e) { throw domainHttp(e); }
    const divisor = await this.settings.require<number>('logistics.volumetric_divisor');
    const step = await this.settings.get<string | number>('logistics.weight_rounding_step_kg');
    const priorShipments = await this.prisma.client.shipment.count({ where: { orderId: order.id, type: 'OUTBOUND', status: { not: 'CANCELLED' } } });
    const cod = order.paymentMethod === 'CASH_ON_DELIVERY' ? codAmountForShipment(items.map((i) => i.lineTotal.toString()), order.deliveryFeeTotal.toString(), priorShipments === 0) : null;

    return this.prisma.client.$transaction(async (tx) => {
      // Verrou : deux opérateurs ne peuvent pas emballer la même commande en même temps
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      if (await tx.shipmentItem.count({ where: { orderItemId: { in: items.map((i) => i.id) } } })) throw new ConflictException({ code: 'ALREADY_PACKED', message: 'Articles déjà emballés' });
      const tracking = await this.uniqueTracking(tx);
      const shipment = await tx.shipment.create({
        data: {
          publicId: ulid(), trackingNumber: tracking, orderId: order.id, type: 'OUTBOUND', status: 'PACKED', warehouseId: hub.id,
          destinationAddressSnapshot: order.shippingAddressSnapshot as Prisma.InputJsonValue, codAmount: cod?.toFixed(2) ?? '0',
        },
      });
      for (const [n, pkg] of b.packages.entries()) {
        const vol = volumetricWeightKg({ lengthCm: pkg.lengthCm, widthCm: pkg.widthCm, heightCm: pkg.heightCm }, divisor);
        await tx.shipmentPackage.create({
          data: {
            shipmentId: shipment.id, labelCode: `${tracking}-${n + 1}`, weightKg: pkg.weightKg, lengthCm: pkg.lengthCm, widthCm: pkg.widthCm, heightCm: pkg.heightCm,
            billableKg: billableWeightKg(pkg.weightKg, vol, step === null ? null : String(step)).toFixed(3),
            items: { create: pkg.items.map((it) => ({ orderItemId: byPublic.get(it.orderItemId)!.id, quantity: it.quantity })) },
          },
        });
      }
      await track(tx, shipment, 'PACKED', actorId, { locationText: hub.name });
      return { id: shipment.publicId, trackingNumber: tracking, packages: b.packages.map((_, n) => `${tracking}-${n + 1}`), codAmount: cod?.toFixed(0) ?? '0' };
    });
  }

  private async uniqueTracking(tx: Tx) {
    for (let i = 0; i < 5; i++) {
      const t = generateTrackingNumber((n) => randomInt(0, n));
      if (!(await tx.shipment.findUnique({ where: { trackingNumber: t } }))) return t;
    }
    throw new Error('Génération du numéro de suivi impossible');
  }

  private async shipmentTransition(tx: Tx, s: { id: bigint; status: string; attemptsCount: number }, action: Parameters<typeof nextShipmentStatus>[1], extra: Prisma.ShipmentUpdateManyMutationInput = {}, maxAttempts?: number | null) {
    const to = nextShipmentStatus(s.status as ShipmentStatus, action, { attempts: s.attemptsCount, maxAttempts });
    const { count } = await tx.shipment.updateMany({ where: { id: s.id, status: s.status as never }, data: { ...extra, status: to } });
    if (count !== 1) throw new DomainError('CONCURRENT_UPDATE', 'Le colis a été modifié entre-temps');
    return to;
  }

  /** Tournée : collectes et livraisons d'un livreur pour une journée, dans l'ordre de passage. */
  async createRoute(b: z.output<typeof routeCreateSchema>) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Abidjan' }).format(new Date());
    if (b.date < today) throw new UnprocessableEntityException({ code: 'ROUTE_IN_PAST', message: 'Date de tournée passée' });
    const agent = await this.prisma.client.deliveryAgent.findFirst({ where: { user: { publicId: b.courierId } } });
    if (!agent || agent.status !== 'ACTIVE') throw new UnprocessableEntityException({ code: 'COURIER_UNAVAILABLE', message: 'Livreur inconnu ou inactif' });
    const zone = b.zoneCode ? await this.prisma.client.deliveryZone.findUnique({ where: { code: b.zoneCode } }) : null;
    if (b.zoneCode && !zone) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Zone introuvable' });
    return domainCall(() => this.prisma.client.$transaction(async (tx) => {
      const route = await tx.deliveryRoute.create({ data: { publicId: ulid(), routeDate: new Date(`${b.date}T00:00:00Z`), agentId: agent.id, zoneId: zone?.id ?? null, status: 'PLANNED' } });
      for (const [i, stop] of b.stops.entries()) {
        if (stop.kind === 'PICKUP') {
          const p = await tx.pickupRequest.findUnique({ where: { publicId: stop.id } });
          if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: `Collecte ${stop.id} introuvable` });
          const { count } = await tx.pickupRequest.updateMany({ where: { id: p.id, status: { in: [...OPEN_PICKUP] } }, data: { status: 'ASSIGNED' } });
          if (count !== 1) throw new ConflictException({ code: 'STOP_UNAVAILABLE', message: `Collecte ${stop.id} déjà affectée ou terminée` });
          await tx.deliveryAssignment.create({ data: { routeId: route.id, kind: 'PICKUP', pickupRequestId: p.id, sequence: i + 1 } });
        } else {
          const s = await tx.shipment.findUnique({ where: { publicId: stop.id } });
          if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: `Colis ${stop.id} introuvable` });
          await this.shipmentTransition(tx, s, 'ASSIGN');
          await tx.deliveryAssignment.create({ data: { routeId: route.id, kind: 'DELIVERY', shipmentId: s.id, sequence: i + 1 } });
          await track(tx, s, 'ASSIGNED', null);
        }
      }
      return { id: route.publicId, status: route.status, stops: b.stops.length };
    }));
  }

  /** Annulation d'une tournée non commencée : chaque arrêt redevient disponible. */
  async cancelRoute(publicId: string) {
    const route = await this.prisma.client.deliveryRoute.findUnique({ where: { publicId }, include: { assignments: { include: { shipment: true, pickupRequest: true } } } });
    if (!route) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Tournée introuvable' });
    await domainCall(() => this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.deliveryRoute.updateMany({ where: { id: route.id, status: 'PLANNED' }, data: { status: 'CANCELLED' } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Seule une tournée non commencée peut être annulée' });
      for (const a of route.assignments) {
        if (a.status !== 'PENDING') continue;
        await tx.deliveryAssignment.update({ where: { id: a.id }, data: { status: 'SKIPPED' } });
        if (a.pickupRequest?.status === 'ASSIGNED') await tx.pickupRequest.update({ where: { id: a.pickupRequest.id }, data: { status: a.pickupRequest.windowStart ? 'SCHEDULED' : 'REQUESTED' } });
        if (a.shipment?.status === 'ASSIGNED') await this.shipmentTransition(tx, a.shipment, 'UNASSIGN');
      }
    }));
  }

  /** Après une tentative infructueuse, la logistique peut décider le retour sans nouvelle tentative. */
  async giveUp(publicId: string, actorId: bigint, reason: string) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Colis introuvable' });
    await domainCall(() => this.prisma.client.$transaction(async (tx) => {
      await this.shipmentTransition(tx, s, 'GIVE_UP');
      await track(tx, s, 'RETURNING', actorId, { label: `Retour décidé : ${reason}`.slice(0, 200) });
    }));
  }

  /** Colis revenu au hub : ses sous-commandes sont rendues au vendeur, la marchandise réintègre son stock. */
  async receiveReturn(publicId: string, actorId: bigint) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId }, include: { packages: { include: { items: { include: { orderItem: true } } } } } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Colis introuvable' });
    const subIds = [...new Set(s.packages.flatMap((p) => p.items.map((i) => i.orderItem.subOrderId)))];
    await domainCall(() => this.prisma.client.$transaction(async (tx) => {
      await this.shipmentTransition(tx, s, 'RECEIVE_RETURN');
      await track(tx, s, 'RETURNED', actorId);
      for (const id of subIds) await cancelConfirmedSubOrder(tx, id, ['DELIVERY_FAILED', 'QC_PASSED'], 'RETURNED_TO_SELLER', 'ADMIN', actorId, 'Livraison impossible : colis retourné');
    }));
  }

  /** Expose la transition (utilisée par le service livreur). */
  transition(tx: Tx, s: { id: bigint; status: string; attemptsCount: number }, action: Parameters<typeof nextShipmentStatus>[1], extra: Prisma.ShipmentUpdateManyMutationInput = {}, maxAttempts?: number | null) {
    return this.shipmentTransition(tx, s, action, extra, maxAttempts);
  }
}
