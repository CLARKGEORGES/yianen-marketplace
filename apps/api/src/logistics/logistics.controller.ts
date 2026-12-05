import { ConflictException, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Patch, Post, Req, UnprocessableEntityException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { dec, sum } from '@yianen/domain';
import {
  courierCreateSchema, courierStatusSchema, discrepancySchema, hubCreateSchema, packSchema, pickupScheduleSchema, qcSchema, reasonSchema, reconcileSchema,
  remitSchema, routeCreateSchema, shipmentCostSchema, ulidSchema,
  identifierSchema,
} from '@yianen/validation';
import { z } from 'zod';
import { PermissionsService } from '../access/permissions.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { financeCall } from '../finance/finance-errors';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { CodService } from './cod.service';
import { LogisticsService } from './logistics.service';

const idPipe = new ZodPipe(ulidSchema);
const pickupsQuery = z.object({
  status: z.enum(['REQUESTED', 'SCHEDULED', 'ASSIGNED', 'PICKED_UP', 'FAILED', 'CANCELLED']).optional(),
  /** File du hub : collectes dont la sous-commande attend réception ou contrôle (PICKED_UP, AT_HUB, QC_FAILED). */
  subOrderStatus: z.enum(['READY_FOR_PICKUP', 'PICKED_UP', 'AT_HUB', 'QC_FAILED']).optional(),
});
const shipmentsQuery = z.object({ status: z.enum(['PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RETURNING', 'RETURNED', 'CANCELLED']).optional() });
const routesQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const candidateQuery = z.object({ identifier: identifierSchema });
const cashQuery = z.object({ status: z.enum(['COLLECTED', 'REMITTED', 'RECONCILED', 'DISCREPANCY']).optional(), courierId: ulidSchema.optional() });
type Snapshot = Record<string, string | null>;

/** Opérations logistiques du hub (responsable logistique / opérateurs). */
@ApiTags('Administration — logistique')
@ApiBearerAuth()
@Controller('admin/logistics')
export class AdminLogisticsController {
  constructor(private readonly prisma: PrismaService, private readonly logistics: LogisticsService, private readonly cod: CodService, private readonly audit: AuditService, private readonly perms: PermissionsService) {}

  private log(u: AuthUser, req: Request, action: string, resourceType: string, resourceId: string, after?: unknown) {
    return this.audit.log({ action: `logistics.${action}`, resourceType, resourceId, actorId: u.userId, after, client: clientInfo(req) });
  }

  // ---------- Hubs et livreurs
  @Get('hubs')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminHubsList', summary: 'Hubs YIANEN' })
  async hubs() {
    const rows = await this.prisma.client.warehouse.findMany({ where: { type: 'YIANEN_HUB' }, include: { location: true }, orderBy: { code: 'asc' } });
    return rows.map((h) => ({ code: h.code, name: h.name, location: h.location.name, address: h.address, isActive: h.isActive }));
  }

  @Post('hubs')
  @RequirePermissions('couriers:manage')
  @ApiOperation({ operationId: 'adminHubCreate', summary: 'Déclarer un hub' })
  @ApiZodBody(hubCreateSchema)
  async createHub(@CurrentUser() u: AuthUser, @ZBody(hubCreateSchema) b: z.output<typeof hubCreateSchema>, @Req() req: Request) {
    if (await this.prisma.client.warehouse.findUnique({ where: { code: b.code } })) throw new ConflictException({ code: 'HUB_EXISTS', message: 'Code déjà utilisé' });
    const loc = await this.prisma.client.deliveryLocation.findUnique({ where: { id: BigInt(b.locationId) } });
    if (!loc) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commune introuvable' });
    await this.prisma.client.warehouse.create({ data: { code: b.code, name: b.name, type: 'YIANEN_HUB', locationId: loc.id, address: b.address } });
    await this.log(u, req, 'hub_created', 'warehouse', b.code, b);
    return { code: b.code };
  }

  @Get('couriers')
  @RequirePermissions('couriers:manage')
  @ApiOperation({ operationId: 'adminCouriersList', summary: 'Livreurs' })
  async couriers() {
    const rows = await this.prisma.client.deliveryAgent.findMany({ include: { user: true }, orderBy: { id: 'asc' } });
    return rows.map((a) => ({ userId: a.user.publicId, name: [a.user.firstName, a.user.lastName].filter(Boolean).join(' '), phone: a.user.phoneE164, type: a.type, vehicle: a.vehicle, zones: a.zoneIds, status: a.status, geolocationConsent: !!a.geolocConsentAt }));
  }

  @Get('couriers/candidate')
  @RequirePermissions('couriers:manage')
  @ApiOperation({ operationId: 'adminCourierCandidate', summary: 'Retrouver un compte par e-mail ou téléphone avant d’en faire un livreur' })
  async candidate(@ZQuery(candidateQuery) q: z.output<typeof candidateQuery>) {
    const id = q.identifier;
    const user = await this.prisma.client.user.findFirst({ where: { ...(id.kind === 'email' ? { email: id.value } : { phoneE164: id.value }), deletedAt: null } });
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Aucun compte avec cet identifiant' });
    return { userId: user.publicId, name: [user.firstName, user.lastName].filter(Boolean).join(' '), phone: user.phoneE164, phoneVerified: !!user.phoneVerifiedAt, status: user.status };
  }

  @Post('couriers')
  @RequirePermissions('couriers:manage')
  @ApiOperation({ operationId: 'adminCourierCreate', summary: 'Faire d’un compte existant un livreur (rôle Livreur attribué)' })
  @ApiZodBody(courierCreateSchema)
  async createCourier(@CurrentUser() u: AuthUser, @ZBody(courierCreateSchema) b: z.output<typeof courierCreateSchema>, @Req() req: Request) {
    const user = await this.prisma.client.user.findUnique({ where: { publicId: b.userId } });
    if (!user || user.status !== 'ACTIVE') throw new NotFoundException({ code: 'NOT_FOUND', message: 'Compte introuvable ou inactif' });
    if (!user.phoneE164 || !user.phoneVerifiedAt) throw new UnprocessableEntityException({ code: 'PHONE_REQUIRED', message: 'Le livreur doit avoir un téléphone vérifié' });
    const zones = await this.prisma.client.deliveryZone.findMany({ where: { code: { in: b.zoneCodes } } });
    if (zones.length !== b.zoneCodes.length) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Zone inconnue' });
    if (await this.prisma.client.deliveryAgent.findUnique({ where: { userId: user.id } })) throw new ConflictException({ code: 'COURIER_EXISTS', message: 'Déjà livreur' });
    const role = await this.prisma.client.role.findUniqueOrThrow({ where: { code: 'COURIER' } });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.deliveryAgent.create({ data: { userId: user.id, type: b.type, vehicle: b.vehicle ?? null, zoneIds: b.zoneCodes, status: 'ACTIVE' } });
      if (!(await tx.userRole.findFirst({ where: { userId: user.id, roleId: role.id } }))) await tx.userRole.create({ data: { userId: user.id, roleId: role.id, grantedBy: u.userId } });
    });
    await this.perms.invalidate(user.id);
    await this.log(u, req, 'courier_created', 'user', user.publicId, b);
    return { userId: user.publicId, status: 'ACTIVE' };
  }

  @Patch('couriers/:userId')
  @RequirePermissions('couriers:manage')
  @ApiOperation({ operationId: 'adminCourierStatus', summary: 'Activer, désactiver ou suspendre un livreur' })
  @ApiZodBody(courierStatusSchema)
  async courierStatus(@CurrentUser() u: AuthUser, @Param('userId', idPipe) userId: string, @ZBody(courierStatusSchema) b: z.output<typeof courierStatusSchema>, @Req() req: Request) {
    const a = await this.prisma.client.deliveryAgent.findFirst({ where: { user: { publicId: userId } } });
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Livreur introuvable' });
    await this.prisma.client.deliveryAgent.update({ where: { id: a.id }, data: { status: b.status } });
    await this.log(u, req, 'courier_status', 'user', userId, b);
    return { status: b.status };
  }

  // ---------- Collectes, hub, contrôle qualité
  @Get('pickups')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminPickupsList', summary: 'Demandes de collecte chez les vendeurs' })
  async pickups(@ZQuery(pickupsQuery) q: z.output<typeof pickupsQuery>) {
    const rows = await this.prisma.client.pickupRequest.findMany({ where: { status: q.status, subOrder: q.subOrderStatus ? { status: q.subOrderStatus } : undefined }, include: { subOrder: true, items: { include: { orderItem: true } } }, orderBy: { id: 'asc' }, take: 300 });
    return rows.map((p) => {
      const a = p.pickupAddressSnapshot as Snapshot;
      return {
        id: p.publicId, subOrder: { id: p.subOrder.publicId, number: p.subOrder.subOrderNumber, status: p.subOrder.status }, status: p.status,
        address: { store: a.store, location: a.location, zone: a.zone, street: a.street, landmark: a.landmark }, windowStart: p.windowStart?.toISOString() ?? null, windowEnd: p.windowEnd?.toISOString() ?? null,
        items: p.items.map((i) => ({ id: i.orderItem.publicId, title: i.orderItem.titleSnapshot, quantity: i.qtyExpected, qcStatus: i.qcStatus })),
      };
    });
  }

  @Post('pickups/:id/schedule')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminPickupSchedule', summary: 'Fixer le créneau de collecte (visible par le vendeur)' })
  @ApiZodBody(pickupScheduleSchema)
  async schedule(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(pickupScheduleSchema) b: z.output<typeof pickupScheduleSchema>, @Req() req: Request) {
    await this.logistics.schedulePickup(id, b);
    await this.log(u, req, 'pickup_scheduled', 'pickup_request', id, b);
    return { status: 'SCHEDULED' };
  }

  @Post('sub-orders/:id/receive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminSubOrderReceive', summary: 'Réception au hub d’une sous-commande collectée' })
  async receive(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    await this.logistics.receiveAtHub(id, u.userId);
    return { status: 'AT_HUB' };
  }

  @Post('sub-orders/:id/qc')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminSubOrderQc', summary: 'Contrôle qualité article par article' })
  @ApiZodBody(qcSchema)
  async qc(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(qcSchema) b: z.output<typeof qcSchema>, @Req() req: Request) {
    const status = await this.logistics.qualityCheck(id, b, u.userId);
    await this.log(u, req, 'quality_check', 'sub_order', id, b);
    return { status };
  }

  @Post('sub-orders/:id/qc-failure/resolve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminQcFailureResolve', summary: 'Contrôle refusé : annuler la sous-commande, article rendu au vendeur' })
  @ApiZodBody(reasonSchema)
  async resolveQc(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(reasonSchema) b: z.output<typeof reasonSchema>, @Req() req: Request) {
    await this.logistics.resolveQcFailure(id, u.userId, b.reason);
    await this.log(u, req, 'qc_failure_resolved', 'sub_order', id, b);
    return { status: 'CANCELLED' };
  }

  // ---------- Emballage et envois
  @Get('ready-to-pack')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminReadyToPack', summary: 'Commandes à emballer (sous-commandes contrôlées, consolidation)' })
  readyToPack() {
    return this.logistics.readyToPack();
  }

  @Post('orders/:id/pack')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminOrderPack', summary: 'Emballer : colis, étiquettes, numéro de suivi, montant à encaisser' })
  @ApiZodBody(packSchema)
  async pack(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(packSchema) b: z.output<typeof packSchema>, @Req() req: Request) {
    const r = await this.logistics.pack(id, b, u.userId);
    await this.log(u, req, 'packed', 'shipment', r.id, { order: id, packages: r.packages.length, partial: b.partial });
    return r;
  }

  @Get('shipments')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminShipmentsList', summary: 'Envois' })
  async shipments(@ZQuery(shipmentsQuery) q: z.output<typeof shipmentsQuery>) {
    const rows = await this.prisma.client.shipment.findMany({ where: { status: q.status, type: 'OUTBOUND' }, include: { order: true, packages: true }, orderBy: { id: 'desc' }, take: 300 });
    return rows.map((s) => {
      const a = s.destinationAddressSnapshot as Snapshot;
      return { id: s.publicId, trackingNumber: s.trackingNumber, order: s.order.orderNumber, status: s.status, attempts: s.attemptsCount, codAmount: s.codAmount.toFixed(0), destination: { location: a.location, zone: a.zone }, packages: s.packages.length };
    });
  }

  @Get('shipments/:id')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminShipmentGet', summary: 'Détail d’un envoi : colis, suivi, preuves, encaissement, coûts et marge' })
  async shipment(@Param('id', idPipe) id: string) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId: id }, include: { order: { include: { shipments: { include: { costs: true } } } }, packages: { include: { items: { include: { orderItem: true } } } }, trackingEvents: { orderBy: { occurredAt: 'asc' } }, proofs: true, cashCollections: true, costs: true } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Envoi introuvable' });
    const orderCosts = sum(s.order.shipments.flatMap((x) => x.costs.map((c) => c.amount.toString())));
    return {
      id: s.publicId, trackingNumber: s.trackingNumber, status: s.status, attempts: s.attemptsCount, codAmount: s.codAmount.toFixed(0), deliveredAt: s.deliveredConfirmedAt?.toISOString() ?? null,
      destination: s.destinationAddressSnapshot,
      packages: s.packages.map((p) => ({ label: p.labelCode, weightKg: p.weightKg.toString(), billableKg: p.billableKg.toString(), items: p.items.map((i) => ({ title: i.orderItem.titleSnapshot, quantity: i.quantity })) })),
      tracking: s.trackingEvents.map((e) => ({ code: e.code, label: e.label, at: e.occurredAt.toISOString() })),
      proofs: s.proofs.map((p) => ({ type: p.type, recipientName: p.recipientName, at: p.capturedAt.toISOString(), hasPhoto: !!p.photoKey })),
      cash: s.cashCollections.map((c) => ({ id: c.publicId, collected: c.amountCollected.toFixed(0), remitted: c.amountRemitted?.toFixed(0) ?? null, status: c.status })),
      costs: s.costs.map((c) => ({ type: c.costType, amount: c.amount.toFixed(0), supplier: c.supplier, at: c.incurredAt.toISOString() })),
      // Marge logistique de la commande = frais facturés − coûts réels de tous ses envois
      orderMargin: { fee: s.order.deliveryFeeTotal.toFixed(0), costs: orderCosts.toFixed(0), margin: dec(s.order.deliveryFeeTotal.toString()).minus(orderCosts).toFixed(0) },
    };
  }

  @Post('shipments/:id/costs')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminShipmentCostAdd', summary: 'Enregistrer un coût réel (livreur, carburant, transporteur…)' })
  @ApiZodBody(shipmentCostSchema)
  async addCost(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(shipmentCostSchema) b: z.output<typeof shipmentCostSchema>, @Req() req: Request) {
    const s = await this.prisma.client.shipment.findUnique({ where: { publicId: id } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Envoi introuvable' });
    await this.prisma.client.shipmentCost.create({ data: { shipmentId: s.id, costType: b.costType, amount: b.amount, supplier: b.supplier ?? null, incurredAt: new Date(), createdBy: u.userId } });
    await this.log(u, req, 'cost_added', 'shipment', id, b);
    return { status: 'ok' };
  }

  @Post('shipments/:id/give-up')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminShipmentGiveUp', summary: 'Renoncer à une nouvelle tentative : retour au hub' })
  @ApiZodBody(reasonSchema)
  async giveUp(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(reasonSchema) b: z.output<typeof reasonSchema>, @Req() req: Request) {
    await this.logistics.giveUp(id, u.userId, b.reason);
    await this.log(u, req, 'shipment_given_up', 'shipment', id, b);
    return { status: 'RETURNING' };
  }

  @Post('shipments/:id/return-received')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminShipmentReturnReceived', summary: 'Colis non livré revenu au hub : rendu au vendeur, remis en stock' })
  async returnReceived(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    await this.logistics.receiveReturn(id, u.userId);
    await this.log(u, req, 'return_received', 'shipment', id);
    return { status: 'RETURNED' };
  }

  // ---------- Tournées
  @Get('routes')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminRoutesList', summary: 'Tournées' })
  async routes(@ZQuery(routesQuery) q: z.output<typeof routesQuery>) {
    const rows = await this.prisma.client.deliveryRoute.findMany({ where: q.date ? { routeDate: new Date(`${q.date}T00:00:00Z`) } : {}, include: { agent: { include: { user: true } }, assignments: true }, orderBy: { id: 'desc' }, take: 200 });
    return rows.map((r) => ({
      id: r.publicId, date: r.routeDate.toISOString().slice(0, 10), status: r.status, courier: { id: r.agent.user.publicId, name: [r.agent.user.firstName, r.agent.user.lastName].filter(Boolean).join(' ') },
      stops: r.assignments.length, done: r.assignments.filter((a) => a.status === 'DONE').length, failed: r.assignments.filter((a) => a.status === 'FAILED').length,
    }));
  }

  @Post('routes')
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminRouteCreate', summary: 'Planifier une tournée (collectes et livraisons ordonnées)' })
  @ApiZodBody(routeCreateSchema)
  async createRoute(@CurrentUser() u: AuthUser, @ZBody(routeCreateSchema) b: z.output<typeof routeCreateSchema>, @Req() req: Request) {
    const r = await this.logistics.createRoute(b);
    await this.log(u, req, 'route_created', 'delivery_route', r.id, b);
    return r;
  }

  @Post('routes/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('logistics:operate')
  @ApiOperation({ operationId: 'adminRouteCancel', summary: 'Annuler une tournée non commencée' })
  async cancelRoute(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    await this.logistics.cancelRoute(id);
    await this.log(u, req, 'route_cancelled', 'delivery_route', id);
    return { status: 'CANCELLED' };
  }

  // ---------- Caisse COD
  @Get('cash')
  @RequirePermissions('cod:remit')
  @ApiOperation({ operationId: 'adminCashList', summary: 'Encaissements à la livraison par livreur' })
  async cash(@ZQuery(cashQuery) q: z.output<typeof cashQuery>) {
    const rows = await this.prisma.client.cashCollection.findMany({ where: { status: q.status, ...(q.courierId ? { courier: { user: { publicId: q.courierId } } } : {}) }, include: { shipment: { include: { order: true } }, courier: { include: { user: true } } }, orderBy: { id: 'asc' }, take: 500 });
    return rows.map((c) => ({
      id: c.publicId, order: c.shipment.order.orderNumber, trackingNumber: c.shipment.trackingNumber, courier: c.courier.user.publicId, collected: c.amountCollected.toFixed(0),
      remitted: c.amountRemitted?.toFixed(0) ?? null, status: c.status, collectedAt: c.collectedAt.toISOString(), reference: c.remittanceRef, note: c.resolutionNote,
    }));
  }

  @Post('cash/remit')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('cod:remit')
  @ApiOperation({ operationId: 'adminCashRemit', summary: 'Remise de caisse d’un livreur au hub (montant compté par encaissement)' })
  @ApiZodBody(remitSchema)
  async remit(@CurrentUser() u: AuthUser, @ZBody(remitSchema) b: z.output<typeof remitSchema>, @Req() req: Request) {
    const r = await this.cod.remit(b, u.userId);
    await this.log(u, req, 'cash_remitted', 'delivery_agent', b.courierId, r);
    return r;
  }
}

/** Rapprochement des espèces COD par la finance (déclenche l'encaissement comptable). */
@ApiTags('Administration — finance')
@ApiBearerAuth()
@Controller('admin/finance/cod')
export class CodFinanceController {
  constructor(private readonly cod: CodService, private readonly audit: AuditService) {}

  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliations:write')
  @ApiOperation({ operationId: 'adminCodReconcile', summary: 'Rapprocher des remises conformes' })
  @ApiZodBody(reconcileSchema)
  async reconcile(@CurrentUser() u: AuthUser, @ZBody(reconcileSchema) b: z.output<typeof reconcileSchema>, @Req() req: Request) {
    const r = await financeCall(() => this.cod.reconcile(b.collectionIds, u.userId));
    await this.audit.log({ action: 'finance.cod_reconciled', resourceType: 'cash_collection', resourceId: b.collectionIds.join(',').slice(0, 64), actorId: u.userId, after: { ...b, ...r }, client: clientInfo(req) });
    return r;
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliations:write')
  @ApiOperation({ operationId: 'adminCodResolve', summary: 'Traiter un écart de caisse (régularisé ou passé en perte)' })
  @ApiZodBody(discrepancySchema)
  async resolve(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(discrepancySchema) b: z.output<typeof discrepancySchema>, @Req() req: Request) {
    const r = await financeCall(() => this.cod.resolveDiscrepancy(id, b, u.userId));
    await this.audit.log({ action: 'finance.cod_discrepancy_resolved', resourceType: 'cash_collection', resourceId: id, actorId: u.userId, after: { ...b, ...r }, client: clientInfo(req) });
    return r;
  }
}

