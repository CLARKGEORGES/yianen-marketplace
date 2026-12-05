import { ConflictException, Controller, ForbiddenException, Get, HttpCode, HttpStatus, NotFoundException, Param, Patch, Post, Req, UnprocessableEntityException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Prisma } from '@yianen/database';
import { rateCardSchema, ulidSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';

const locationUpdate = z.object({ zoneCode: z.string().regex(/^[A-Z0-9_]{1,16}$/).optional(), isServiceable: z.boolean().optional(), codAllowed: z.boolean().optional() });

/**
 * Paramétrage logistique : zones, communes, grilles tarifaires versionnées.
 * Une grille est proposée puis approuvée par une AUTRE personne (double validation) ; elle remplace la précédente à sa date d'effet.
 */
@ApiTags('Administration — livraison')
@ApiBearerAuth()
@Controller('admin/delivery')
export class DeliveryConfigController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('zones')
  @RequirePermissions('delivery_config:read')
  @ApiOperation({ operationId: 'adminDeliveryZones', summary: 'Zones, communes et grilles en vigueur' })
  async zones() {
    const zones = await this.prisma.client.deliveryZone.findMany({ include: { locations: { orderBy: { name: 'asc' } }, rateCards: { where: { status: { in: ['ACTIVE', 'PENDING_APPROVAL'] } }, orderBy: { validFrom: 'desc' } } }, orderBy: { code: 'asc' } });
    return zones.map((z) => ({
      code: z.code, name: z.name, isActive: z.isActive,
      locations: z.locations.filter((l) => l.type !== 'REGION').map((l) => ({ id: l.id.toString(), name: l.name, type: l.type, isServiceable: l.isServiceable, codAllowed: l.codAllowed })),
      rateCards: z.rateCards.map((c) => ({ id: c.publicId, name: c.name, kind: c.kind, status: c.status, validFrom: c.validFrom.toISOString(), validTo: c.validTo?.toISOString() ?? null })),
    }));
  }

  @Patch('locations/:id')
  @RequirePermissions('delivery_config:write')
  @ApiOperation({ operationId: 'adminDeliveryLocationUpdate', summary: 'Rattacher une commune à une zone, desserte, paiement à la livraison' })
  async updateLocation(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(z.string().regex(/^\d{1,18}$/))) id: string, @ZBody(locationUpdate) b: z.output<typeof locationUpdate>, @Req() req: Request) {
    const loc = await this.prisma.client.deliveryLocation.findUnique({ where: { id: BigInt(id) } });
    if (!loc) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commune introuvable' });
    const zone = b.zoneCode ? await this.prisma.client.deliveryZone.findUnique({ where: { code: b.zoneCode } }) : null;
    if (b.zoneCode && !zone) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Zone introuvable' });
    await this.prisma.client.deliveryLocation.update({ where: { id: loc.id }, data: { ...(zone ? { zoneId: zone.id } : {}), isServiceable: b.isServiceable, codAllowed: b.codAllowed } });
    await this.audit.log({ action: 'delivery.location_updated', resourceType: 'delivery_location', resourceId: id, actorId: u.userId, before: { zoneId: loc.zoneId.toString(), isServiceable: loc.isServiceable, codAllowed: loc.codAllowed }, after: b, client: clientInfo(req) });
    return { status: 'ok' as const };
  }

  @Post('rate-cards')
  @RequirePermissions('delivery_config:write')
  @ApiOperation({ operationId: 'adminRateCardCreate', summary: 'Proposer une grille tarifaire (soumise à approbation)' })
  @ApiZodBody(rateCardSchema)
  async create(@CurrentUser() u: AuthUser, @ZBody(rateCardSchema) b: z.output<typeof rateCardSchema>, @Req() req: Request) {
    const zone = await this.prisma.client.deliveryZone.findUnique({ where: { code: b.zoneCode } });
    if (!zone) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Zone introuvable' });
    // Pas de tarif rétroactif : les commandes passées gardent leur devis, la nouvelle grille vaut pour l'avenir
    if (b.validFrom.getTime() < Date.now() - 5 * 60_000) throw new UnprocessableEntityException({ code: 'RETROACTIVE_RATE_CARD', message: 'La date d’effet ne peut pas être dans le passé' });
    const card = await this.prisma.client.deliveryRateCard.create({
      data: {
        publicId: ulid(), zoneId: zone.id, name: b.name, kind: b.kind, validFrom: b.validFrom, status: 'PENDING_APPROVAL', createdBy: u.userId,
        weightRanges: { create: b.weightRanges.map((r) => ({ minKg: r.minKg, maxKg: r.maxKg ?? null, basePrice: r.basePrice, pricePerExtraKg: r.pricePerExtraKg ?? '0' })) },
        surcharges: { create: b.surcharges.map((s) => ({ code: s.code, label: s.label, lineType: s.lineType, calcType: s.calcType, value: s.value, appliesWhen: (s.appliesWhen ?? Prisma.JsonNull) as Prisma.InputJsonValue, validFrom: b.validFrom })) },
      },
    });
    await this.audit.log({ action: 'delivery.rate_card_proposed', resourceType: 'delivery_rate_card', resourceId: card.publicId, actorId: u.userId, after: b, client: clientInfo(req) });
    return { id: card.publicId, status: card.status };
  }

  @Post('rate-cards/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('delivery_config:approve')
  @ApiOperation({ operationId: 'adminRateCardApprove', summary: 'Approuver une grille (par une autre personne que son auteur)' })
  async approve(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    const card = await this.prisma.client.deliveryRateCard.findUnique({ where: { publicId: id } });
    if (!card) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Grille introuvable' });
    if (card.status !== 'PENDING_APPROVAL') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Grille déjà traitée' });
    if (card.createdBy === u.userId) throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'La grille doit être approuvée par une autre personne que son auteur' });
    await this.prisma.client.$transaction(async (tx) => {
      // La grille en vigueur s'arrête à la date d'effet de la nouvelle : jamais deux grilles actives au même instant
      await tx.deliveryRateCard.updateMany({
        where: { zoneId: card.zoneId, kind: card.kind, status: 'ACTIVE', validFrom: { lt: card.validFrom }, OR: [{ validTo: null }, { validTo: { gt: card.validFrom } }] },
        data: { validTo: card.validFrom },
      });
      await tx.deliveryRateCard.updateMany({ where: { zoneId: card.zoneId, kind: card.kind, status: 'ACTIVE', validFrom: { gte: card.validFrom } }, data: { status: 'RETIRED' } });
      await tx.deliveryRateCard.update({ where: { id: card.id }, data: { status: 'ACTIVE', approvedBy: u.userId, approvedAt: new Date() } });
      await this.audit.log({ action: 'delivery.rate_card_approved', resourceType: 'delivery_rate_card', resourceId: card.publicId, actorId: u.userId, client: clientInfo(req) }, tx);
    });
    return { status: 'ACTIVE' };
  }

  @Get('rate-cards/:id')
  @RequirePermissions('delivery_config:read')
  @ApiOperation({ operationId: 'adminRateCardGet', summary: 'Détail d’une grille' })
  async get(@Param('id', new ZodPipe(ulidSchema)) id: string) {
    const c = await this.prisma.client.deliveryRateCard.findUnique({ where: { publicId: id }, include: { zone: true, weightRanges: { orderBy: { minKg: 'asc' } }, surcharges: true } });
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Grille introuvable' });
    return {
      id: c.publicId, zone: c.zone.code, name: c.name, kind: c.kind, status: c.status, validFrom: c.validFrom.toISOString(), validTo: c.validTo?.toISOString() ?? null,
      weightRanges: c.weightRanges.map((r) => ({ minKg: r.minKg.toString(), maxKg: r.maxKg?.toString() ?? null, basePrice: r.basePrice.toFixed(0), pricePerExtraKg: r.pricePerExtraKg.toFixed(0) })),
      surcharges: c.surcharges.map((s) => ({ code: s.code, label: s.label, lineType: s.lineType, calcType: s.calcType, value: s.value.toString(), appliesWhen: s.appliesWhen })),
    };
  }
}
