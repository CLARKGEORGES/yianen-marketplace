import { Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { consentSchema, deliverSchema, pickupCollectSchema, stopFailSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { RateLimit } from '../security/rate-limit';
import { CourierService } from './courier.service';

const idPipe = new ZodPipe(ulidSchema);
const failWithPos = stopFailSchema.and(z.object({ latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional() }));
const routesQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
type Snapshot = Record<string, string | null>;

/** Application livreur (PWA) : ses tournées du jour, ses arrêts, les preuves de remise et l'encaissement. */
@ApiTags('Livreur')
@ApiBearerAuth()
@Controller('courier')
export class CourierController {
  constructor(private readonly courier: CourierService, private readonly prisma: PrismaService) {}

  @Get('me')
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierMe', summary: 'Mon profil livreur' })
  async me(@CurrentUser() u: AuthUser) {
    const a = await this.courier.agent(u.userId);
    return { type: a.type, vehicle: a.vehicle, zones: a.zoneIds, status: a.status, geolocationConsent: !!a.geolocConsentAt };
  }

  @Post('consent')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierConsent', summary: 'Consentement à la géolocalisation pendant les tournées (révocable)' })
  @ApiZodBody(consentSchema)
  async consent(@CurrentUser() u: AuthUser, @ZBody(consentSchema) b: z.output<typeof consentSchema>) {
    await this.courier.setConsent(u.userId, b.geolocation);
    return { geolocationConsent: b.geolocation };
  }

  @Get('routes')
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierRoutes', summary: 'Mes tournées (du jour par défaut)' })
  async routes(@CurrentUser() u: AuthUser, @ZQuery(routesQuery) q: z.output<typeof routesQuery>) {
    const a = await this.courier.agent(u.userId);
    const date = q.date ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Abidjan' }).format(new Date());
    const rows = await this.prisma.client.deliveryRoute.findMany({ where: { agentId: a.id, OR: [{ routeDate: new Date(`${date}T00:00:00Z`) }, { status: 'IN_PROGRESS' }] }, include: { assignments: true }, orderBy: { id: 'asc' } });
    return rows.map((r) => ({ id: r.publicId, date: r.routeDate.toISOString().slice(0, 10), status: r.status, stops: r.assignments.length, pending: r.assignments.filter((x) => x.status === 'PENDING').length }));
  }

  /** Coordonnées des destinataires et vendeurs : seulement pour SES tournées non terminées (minimisation des données). */
  @Get('routes/:id')
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierRouteGet', summary: 'Arrêts d’une tournée, dans l’ordre' })
  async route(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    const a = await this.courier.agent(u.userId);
    const r = await this.prisma.client.deliveryRoute.findFirst({
      where: { publicId: id, agentId: a.id },
      include: { assignments: { orderBy: { sequence: 'asc' }, include: { shipment: { include: { packages: true } }, pickupRequest: { include: { items: { include: { orderItem: true } } } } } } },
    });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Tournée introuvable' });
    const open = r.status === 'PLANNED' || r.status === 'IN_PROGRESS';
    return {
      id: r.publicId, date: r.routeDate.toISOString().slice(0, 10), status: r.status,
      stops: r.assignments.map((s) => {
        const base = { sequence: s.sequence, kind: s.kind, status: s.status, failureReason: s.failureReason };
        if (s.shipment) {
          const d = s.shipment.destinationAddressSnapshot as Snapshot;
          return {
            ...base, shipmentId: s.shipment.publicId, trackingNumber: s.shipment.trackingNumber, packages: s.shipment.packages.map((p) => p.labelCode), codAmount: s.shipment.codAmount.toFixed(0),
            address: open ? { recipientName: d.recipientName, phone: d.phone, location: d.location, street: d.street, landmark: d.landmark, latitude: d.latitude, longitude: d.longitude } : { location: d.location },
          };
        }
        const p = s.pickupRequest!;
        const a2 = p.pickupAddressSnapshot as Snapshot;
        return {
          ...base, pickupId: p.publicId, windowStart: p.windowStart?.toISOString() ?? null, windowEnd: p.windowEnd?.toISOString() ?? null,
          address: open ? { store: a2.store, recipientName: a2.recipientName, phone: a2.phone, location: a2.location, street: a2.street, landmark: a2.landmark } : { store: a2.store, location: a2.location },
          items: p.items.map((i) => ({ orderItemId: i.orderItem.publicId, title: i.orderItem.titleSnapshot, sku: i.orderItem.skuSnapshot, quantity: i.qtyExpected })),
        };
      }),
    };
  }

  @Post('routes/:id/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierRouteStart', summary: 'Démarrer la tournée (codes de remise envoyés aux clients)' })
  start(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    return this.courier.startRoute(u.userId, id);
  }

  @Post('routes/:id/end')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierRouteEnd', summary: 'Terminer la tournée (arrêts non faits libérés)' })
  end(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    return this.courier.endRoute(u.userId, id);
  }

  @Post('pickups/:id/collect')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierPickupCollect', summary: 'Collecte effectuée (quantités scannées = quantités commandées)' })
  @ApiZodBody(pickupCollectSchema)
  async collect(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(pickupCollectSchema) b: z.output<typeof pickupCollectSchema>) {
    await this.courier.collectPickup(u.userId, id, b);
    return { status: 'PICKED_UP' };
  }

  @Post('pickups/:id/fail')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierPickupFail', summary: 'Collecte impossible (motif)' })
  @ApiZodBody(stopFailSchema)
  async failPickup(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(stopFailSchema) b: z.output<typeof stopFailSchema>) {
    await this.courier.failPickup(u.userId, id, b);
    return { status: 'FAILED' };
  }

  @Post('shipments/:id/resend-code')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @RateLimit({ name: 'delivery-otp-resend', limit: 10, windowSeconds: 3600, by: ['ip'] })
  @ApiOperation({ operationId: 'courierResendCode', summary: 'Renvoyer le code de remise au client (3 envois max par jour)' })
  async resend(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    await this.courier.resendOtp(u.userId, id);
    return { status: 'SENT' };
  }

  @Post('shipments/:id/proof-upload')
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierProofUpload', summary: 'Emplacement d’envoi de la photo de remise (si autorisée)' })
  proofUpload(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    return this.courier.proofUpload(u.userId, id);
  }

  @Post('shipments/:id/deliver')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @RateLimit({ name: 'delivery-confirm', limit: 60, windowSeconds: 600, by: ['ip'] })
  @ApiOperation({ operationId: 'courierDeliver', summary: 'Remise au client : code (ou photo + nom), encaissement COD exact' })
  @ApiZodBody(deliverSchema)
  deliver(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(deliverSchema) b: z.output<typeof deliverSchema>) {
    return this.courier.deliver(u.userId, id, b);
  }

  @Post('shipments/:id/fail')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('courier:deliver')
  @ApiOperation({ operationId: 'courierDeliveryFail', summary: 'Tentative infructueuse (motif) ; retour automatique après le maximum paramétré' })
  @ApiZodBody(stopFailSchema)
  fail(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(failWithPos) b: z.output<typeof failWithPos>) {
    return this.courier.failDelivery(u.userId, id, b);
  }
}
