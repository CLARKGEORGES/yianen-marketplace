import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { recordDeliveryConfirmed, transitionSubOrder, type Tx } from '@yianen/commerce';
import { dec } from '@yianen/domain';
import { deliverSchema, pickupCollectSchema, stopFailSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { OtpSender } from '../auth/otp.service';
import { API_ENV, type ApiEnv } from '../config/env';
import { PrismaService } from '../infra/prisma.service';
import { SettingsService } from '../platform/settings.service';
import { hmacHex, randomOtp, safeEqualHex } from '../security/crypto';
import { detectFileType } from '../storage/file-inspection';
import { StorageService } from '../storage/storage.service';
import { domainCall, LogisticsService } from './logistics.service';
import { track } from './logistics-shared';

const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_SENDS = 3;
const PROOF_MAX_BYTES = 5 * 1024 * 1024;
const otpTarget = (shipmentPublicId: string) => `shipment:${shipmentPublicId}`;

/**
 * Application livreur : uniquement ses tournées, ses arrêts, et seulement pendant la tournée.
 * La livraison exige une preuve (code à usage unique reçu par le client, ou photo + nom si autorisé) ;
 * en paiement à la livraison, le montant encaissé doit être exactement le montant dû.
 */
@Injectable()
export class CourierService {
  constructor(
    private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly logistics: LogisticsService,
    private readonly otp: OtpSender, private readonly storage: StorageService, @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async agent(userId: bigint) {
    const a = await this.prisma.client.deliveryAgent.findUnique({ where: { userId } });
    if (!a) throw new ForbiddenException({ code: 'NOT_A_COURIER', message: 'Compte livreur non configuré' });
    if (a.status !== 'ACTIVE') throw new ForbiddenException({ code: 'COURIER_INACTIVE', message: 'Compte livreur inactif' });
    return a;
  }

  async setConsent(userId: bigint, geolocation: boolean) {
    const a = await this.agent(userId);
    await this.prisma.client.deliveryAgent.update({ where: { id: a.id }, data: { geolocConsentAt: geolocation ? new Date() : null } });
  }

  /** Arrêt de tournée appartenant à ce livreur, tournée en cours. */
  private async stop(userId: bigint, where: { shipmentId?: bigint; pickupRequestId?: bigint }) {
    const agent = await this.agent(userId);
    const a = await this.prisma.client.deliveryAssignment.findFirst({ where: { ...where, status: 'PENDING', route: { agentId: agent.id } }, include: { route: true } });
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Arrêt introuvable dans vos tournées' });
    if (a.route.status !== 'IN_PROGRESS') throw new ConflictException({ code: 'ROUTE_NOT_STARTED', message: 'Démarrez la tournée d’abord' });
    return { agent, assignment: a };
  }

  private coords(agent: { geolocConsentAt: Date | null }, lat?: number, lng?: number) {
    // Position enregistrée uniquement si le livreur y a consenti
    return agent.geolocConsentAt && lat !== undefined && lng !== undefined ? { latitude: lat, longitude: lng } : {};
  }

  private async sendOtp(tx: Tx, shipment: { id: bigint; publicId: string; orderId: bigint }) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: shipment.orderId } });
    const phone = (order.shippingAddressSnapshot as { phone?: string }).phone;
    if (!phone) throw new UnprocessableEntityException({ code: 'NO_RECIPIENT_PHONE', message: 'Numéro du destinataire absent' });
    const ttl = await this.settings.require<number>('logistics.delivery_otp_ttl_hours');
    const code = randomOtp();
    await tx.otpCode.create({ data: { userId: order.userId, target: otpTarget(shipment.publicId), purpose: 'DELIVERY_CONFIRMATION', codeHash: hmacHex(this.env.OTP_PEPPER, `${shipment.publicId}:${code}`), expiresAt: new Date(Date.now() + ttl * 3_600_000) } });
    return { phone, code };
  }

  /** Démarrage : les colis partent en livraison et chaque destinataire reçoit son code de remise. */
  async startRoute(userId: bigint, routePublicId: string) {
    const agent = await this.agent(userId);
    const route = await this.prisma.client.deliveryRoute.findFirst({ where: { publicId: routePublicId, agentId: agent.id }, include: { assignments: { where: { status: 'PENDING', kind: 'DELIVERY' }, include: { shipment: { include: { packages: { include: { items: { include: { orderItem: true } } } } } } } } } });
    if (!route) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Tournée introuvable' });
    const toSend: { phone: string; code: string }[] = [];
    await domainCall(() => this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.deliveryRoute.updateMany({ where: { id: route.id, status: 'PLANNED' }, data: { status: 'IN_PROGRESS', startedAt: new Date() } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Tournée déjà démarrée ou close' });
      for (const a of route.assignments) {
        const s = a.shipment!;
        await this.logistics.transition(tx, s, 'START');
        for (const subId of new Set(s.packages.flatMap((p) => p.items.map((i) => i.orderItem.subOrderId)))) await transitionSubOrder(tx, subId, 'DISPATCH', 'COURIER', userId);
        await track(tx, s, 'OUT_FOR_DELIVERY', userId);
        toSend.push(await this.sendOtp(tx, s));
      }
    }));
    // Envoi après validation de la transaction : jamais de code pour une tournée annulée
    for (const m of toSend) await this.otp.send(m.phone, 'sms', m.code, 'DELIVERY_CONFIRMATION');
    return { status: 'IN_PROGRESS', deliveries: toSend.length };
  }

  async resendOtp(userId: bigint, shipmentPublicId: string) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId: shipmentPublicId } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Colis introuvable' });
    await this.stop(userId, { shipmentId: s.id });
    if (s.status !== 'OUT_FOR_DELIVERY') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Colis non en livraison' });
    if ((await this.prisma.client.otpCode.count({ where: { target: otpTarget(s.publicId), purpose: 'DELIVERY_CONFIRMATION', createdAt: { gte: new Date(Date.now() - 24 * 3_600_000) } } })) >= OTP_MAX_SENDS) {
      throw new ConflictException({ code: 'OTP_SEND_LIMIT', message: 'Nombre maximum d’envois atteint : utilisez la preuve par photo ou reportez la livraison' });
    }
    const m = await this.prisma.client.$transaction((tx) => this.sendOtp(tx, s));
    await this.otp.send(m.phone, 'sms', m.code, 'DELIVERY_CONFIRMATION');
  }

  /** Collecte chez le vendeur : chaque article attendu doit être remis en totalité, sinon la collecte est signalée en échec. */
  async collectPickup(userId: bigint, pickupPublicId: string, b: z.output<typeof pickupCollectSchema>) {
    const p = await this.prisma.client.pickupRequest.findUnique({ where: { publicId: pickupPublicId }, include: { items: { include: { orderItem: true } } } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Collecte introuvable' });
    const { assignment } = await this.stop(userId, { pickupRequestId: p.id });
    const want = new Map(p.items.map((i) => [i.orderItem.publicId, i]));
    const ok = b.items.length === p.items.length && b.items.every((i) => want.get(i.orderItemId)?.qtyExpected === i.quantity);
    if (!ok) throw new UnprocessableEntityException({ code: 'PICKUP_INCOMPLETE', message: 'Quantités différentes de la commande : signalez un échec de collecte' });
    await domainCall(() => this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.pickupRequest.updateMany({ where: { id: p.id, status: 'ASSIGNED' }, data: { status: 'PICKED_UP', pickedUpAt: new Date() } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Collecte déjà traitée' });
      for (const i of p.items) await tx.pickupItem.update({ where: { id: i.id }, data: { qtyReceived: i.qtyExpected } });
      await tx.deliveryAssignment.update({ where: { id: assignment.id }, data: { status: 'DONE', completedAt: new Date() } });
      await transitionSubOrder(tx, p.subOrderId, 'PICK_UP', 'COURIER', userId);
    }));
  }

  async failPickup(userId: bigint, pickupPublicId: string, b: z.output<typeof stopFailSchema>) {
    const p = await this.prisma.client.pickupRequest.findUnique({ where: { publicId: pickupPublicId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Collecte introuvable' });
    const { assignment } = await this.stop(userId, { pickupRequestId: p.id });
    await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.pickupRequest.updateMany({ where: { id: p.id, status: 'ASSIGNED' }, data: { status: 'FAILED' } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Collecte déjà traitée' });
      await tx.deliveryAssignment.update({ where: { id: assignment.id }, data: { status: 'FAILED', completedAt: new Date(), failureReason: [b.reasonCode, b.note].filter(Boolean).join(' — ') } });
    });
  }

  /** Emplacement privé pour la photo de remise (autorisée seulement si le paramètre l'active). */
  async proofUpload(userId: bigint, shipmentPublicId: string) {
    if (!(await this.settings.get<boolean>('logistics.photo_proof_allowed'))) throw new ForbiddenException({ code: 'PHOTO_PROOF_DISABLED', message: 'Preuve par photo non autorisée' });
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId: shipmentPublicId } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Colis introuvable' });
    await this.stop(userId, { shipmentId: s.id });
    const key = `proofs/${s.publicId}/${ulid()}`;
    return { key, upload: await this.storage.presignUpload('private', key, PROOF_MAX_BYTES) };
  }

  private async verifyOtp(shipmentPublicId: string, code: string) {
    const otp = await this.prisma.client.otpCode.findFirst({ where: { target: otpTarget(shipmentPublicId), purpose: 'DELIVERY_CONFIRMATION', consumedAt: null }, orderBy: { id: 'desc' } });
    if (!otp || otp.expiresAt < new Date()) throw new UnprocessableEntityException({ code: 'OTP_EXPIRED', message: 'Code expiré : renvoyez un code au client' });
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new UnprocessableEntityException({ code: 'OTP_LOCKED', message: 'Trop d’essais : renvoyez un nouveau code' });
    if (!safeEqualHex(otp.codeHash, hmacHex(this.env.OTP_PEPPER, `${shipmentPublicId}:${code}`))) {
      await this.prisma.client.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new UnprocessableEntityException({ code: 'OTP_INVALID', message: 'Code incorrect' });
    }
    return otp;
  }

  private async verifyPhoto(shipmentPublicId: string, key: string) {
    if (!(await this.settings.get<boolean>('logistics.photo_proof_allowed'))) throw new ForbiddenException({ code: 'PHOTO_PROOF_DISABLED', message: 'Preuve par photo non autorisée' });
    if (!key.startsWith(`proofs/${shipmentPublicId}/`) || key.includes('..')) throw new UnprocessableEntityException({ code: 'PROOF_INVALID', message: 'Photo inconnue' });
    const head = await this.storage.head('private', key);
    if (!head || head.size > PROOF_MAX_BYTES) throw new UnprocessableEntityException({ code: 'PROOF_INVALID', message: 'Photo absente ou trop volumineuse' });
    const type = detectFileType(await this.storage.read('private', key, 'bytes=0-31'));
    if (!type || type === 'application/pdf') throw new UnprocessableEntityException({ code: 'PROOF_INVALID', message: 'La preuve doit être une photo (JPEG, PNG, WebP)' });
  }

  /** Remise au client : preuve, encaissement COD exact, puis livraison confirmée (ouvre le délai de reversement). */
  async deliver(userId: bigint, shipmentPublicId: string, b: z.output<typeof deliverSchema>) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId: shipmentPublicId }, include: { packages: { include: { items: { include: { orderItem: true } } } } } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Colis introuvable' });
    const { agent, assignment } = await this.stop(userId, { shipmentId: s.id });
    if (s.status !== 'OUT_FOR_DELIVERY') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Colis non en livraison' });
    const cod = dec(s.codAmount.toString());
    if (cod.gt(0)) {
      if (b.cashCollected === undefined) throw new UnprocessableEntityException({ code: 'COD_AMOUNT_REQUIRED', message: `Montant encaissé obligatoire (${cod.toFixed(0)} FCFA)` });
      if (!dec(b.cashCollected).equals(cod)) throw new UnprocessableEntityException({ code: 'COD_AMOUNT_MISMATCH', message: `Le client doit régler exactement ${cod.toFixed(0)} FCFA` });
    } else if (b.cashCollected !== undefined && b.cashCollected !== '0') {
      throw new UnprocessableEntityException({ code: 'NOTHING_TO_COLLECT', message: 'Commande déjà payée : rien à encaisser' });
    }
    const otp = b.method === 'OTP' ? await this.verifyOtp(s.publicId, b.otp!) : null;
    if (b.method === 'PHOTO') await this.verifyPhoto(s.publicId, b.photoKey!);
    const now = new Date();
    const pos = this.coords(agent, b.latitude, b.longitude);
    const subIds = [...new Set(s.packages.flatMap((p) => p.items.map((i) => i.orderItem.subOrderId)))];
    await domainCall(() => this.prisma.client.$transaction(async (tx) => {
      await this.logistics.transition(tx, s, 'DELIVER', { deliveredConfirmedAt: now });
      if (otp) {
        const used = await tx.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: now } });
        if (used.count !== 1) throw new ConflictException({ code: 'OTP_ALREADY_USED', message: 'Code déjà utilisé' });
      }
      await tx.deliveryProof.create({
        data: { shipmentId: s.id, type: b.method === 'OTP' ? 'OTP' : 'PHOTO', otpVerifiedAt: otp ? now : null, photoKey: b.photoKey ?? null, recipientName: b.recipientName ?? null, capturedBy: userId, capturedAt: now, ...pos },
      });
      if (cod.gt(0)) {
        await tx.cashCollection.create({
          data: { publicId: ulid(), shipmentId: s.id, courierId: agent.id, amountExpected: cod.toFixed(2), amountCollected: cod.toFixed(2), collectedAt: now, status: 'COLLECTED', idempotencyKey: `cod:shipment:${s.id}` },
        });
      }
      await tx.deliveryAssignment.update({ where: { id: assignment.id }, data: { status: 'DONE', completedAt: now } });
      for (const id of subIds) {
        await transitionSubOrder(tx, id, 'DELIVER', 'COURIER', userId, null, { deliveredConfirmedAt: now });
        // Ouvre la période de reversement (règle des 48 h) ; les fonds COD restent en attente jusqu'au rapprochement de caisse
        await recordDeliveryConfirmed(tx, id, now);
      }
      await track(tx, s, 'DELIVERED', userId, pos);
    }));
    return { status: 'DELIVERED', deliveredAt: now.toISOString(), cashCollected: cod.toFixed(0) };
  }

  async failDelivery(userId: bigint, shipmentPublicId: string, b: z.output<typeof stopFailSchema> & { latitude?: number; longitude?: number }) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId: shipmentPublicId }, include: { packages: { include: { items: { include: { orderItem: true } } } } } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Colis introuvable' });
    const { agent, assignment } = await this.stop(userId, { shipmentId: s.id });
    const max = await this.settings.require<number>('logistics.max_delivery_attempts');
    const reason = [b.reasonCode, b.note].filter(Boolean).join(' — ');
    const subIds = [...new Set(s.packages.flatMap((p) => p.items.map((i) => i.orderItem.subOrderId)))];
    return domainCall(() => this.prisma.client.$transaction(async (tx) => {
      const to = await this.logistics.transition(tx, s, 'FAIL', { attemptsCount: { increment: 1 } }, max);
      await tx.deliveryAssignment.update({ where: { id: assignment.id }, data: { status: 'FAILED', completedAt: new Date(), failureReason: reason.slice(0, 255) } });
      for (const id of subIds) await transitionSubOrder(tx, id, 'FAIL_DELIVERY', 'COURIER', userId, reason);
      await track(tx, s, 'FAILED_ATTEMPT', userId, this.coords(agent, b.latitude, b.longitude));
      if (to === 'RETURNING') await track(tx, s, 'RETURNING', null, { label: `Retour au hub après ${s.attemptsCount + 1} tentative(s)` });
      return { status: to, attempts: s.attemptsCount + 1, maxAttempts: max };
    }));
  }

  /** Fin de tournée : arrêts non effectués libérés (colis de retour au hub, collectes à replanifier). */
  async endRoute(userId: bigint, routePublicId: string) {
    const agent = await this.agent(userId);
    const route = await this.prisma.client.deliveryRoute.findFirst({ where: { publicId: routePublicId, agentId: agent.id }, include: { assignments: { where: { status: 'PENDING' }, include: { shipment: { include: { packages: { include: { items: { include: { orderItem: true } } } } } }, pickupRequest: true } } } });
    if (!route) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Tournée introuvable' });
    return domainCall(() => this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.deliveryRoute.updateMany({ where: { id: route.id, status: 'IN_PROGRESS' }, data: { status: 'COMPLETED', endedAt: new Date() } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Tournée non démarrée ou déjà close' });
      for (const a of route.assignments) {
        await tx.deliveryAssignment.update({ where: { id: a.id }, data: { status: 'SKIPPED' } });
        if (a.pickupRequest?.status === 'ASSIGNED') await tx.pickupRequest.update({ where: { id: a.pickupRequest.id }, data: { status: a.pickupRequest.windowStart ? 'SCHEDULED' : 'REQUESTED' } });
        const s = a.shipment;
        if (s?.status === 'OUT_FOR_DELIVERY') {
          await this.logistics.transition(tx, s, 'RELEASE');
          for (const id of new Set(s.packages.flatMap((p) => p.items.map((i) => i.orderItem.subOrderId)))) {
            const sub = await tx.subOrder.findUniqueOrThrow({ where: { id } });
            if (sub.status === 'OUT_FOR_DELIVERY') await transitionSubOrder(tx, id, 'BACK_TO_HUB', 'COURIER', userId, 'Non livré pendant la tournée');
          }
          await track(tx, s, 'BACK_AT_HUB', userId);
        }
      }
      return { status: 'COMPLETED', skipped: route.assignments.length };
    }));
  }
}
