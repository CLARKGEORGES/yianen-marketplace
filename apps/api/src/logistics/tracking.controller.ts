import { Controller, Get, NotFoundException, Param, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { isValidTrackingNumber } from '@yianen/domain';
import { ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, Public, RequireSellerPermission, type AuthUser } from '../access/decorators';
import { ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { RateLimit } from '../security/rate-limit';
import { SellerContext } from '../sellers/seller-context';

const trackingPipe = new ZodPipe(z.string().trim().toUpperCase().refine(isValidTrackingNumber, 'Numéro de suivi invalide'));

/** Suivi : public par numéro (aucune donnée personnelle), détaillé pour le client, collectes pour le vendeur. */
@ApiTags('Suivi')
@Controller()
export class TrackingController {
  constructor(private readonly prisma: PrismaService, private readonly ctx: SellerContext) {}

  @Public()
  @Get('tracking/:trackingNumber')
  @RateLimit({ name: 'tracking', limit: 30, windowSeconds: 60, by: ['ip'] })
  @ApiOperation({ operationId: 'publicTracking', summary: 'Suivi d’un colis par son numéro (statut et étapes uniquement)' })
  async public(@Param('trackingNumber', trackingPipe) n: string) {
    const s = await this.prisma.client.shipment.findUnique({ where: { trackingNumber: n }, include: { trackingEvents: { orderBy: { occurredAt: 'asc' } } } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Numéro de suivi inconnu' });
    const d = s.destinationAddressSnapshot as { location?: string };
    return { trackingNumber: s.trackingNumber, status: s.status, destination: d.location ?? null, events: s.trackingEvents.map((e) => ({ code: e.code, label: e.label, at: e.occurredAt.toISOString() })) };
  }

  @ApiBearerAuth()
  @Get('me/orders/:id/tracking')
  @ApiOperation({ operationId: 'meOrderTracking', summary: 'Suivi de ma commande : étapes par boutique et colis' })
  async mine(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string) {
    const o = await this.prisma.client.order.findFirst({
      where: { publicId: id, userId: u.userId },
      include: { subOrders: { include: { seller: { include: { store: true } }, statusHistory: { orderBy: { id: 'asc' } } } }, shipments: { include: { trackingEvents: { orderBy: { occurredAt: 'asc' } }, packages: { include: { items: { include: { orderItem: true } } } } } } },
    });
    if (!o) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    return {
      status: o.status,
      subOrders: o.subOrders.map((s) => ({ number: s.subOrderNumber, store: s.seller.store?.name ?? '', status: s.status, steps: s.statusHistory.map((h) => ({ status: h.toStatus, at: h.createdAt.toISOString() })) })),
      shipments: o.shipments.map((s) => ({
        trackingNumber: s.trackingNumber, status: s.status, codAmount: s.codAmount.toFixed(0), deliveredAt: s.deliveredConfirmedAt?.toISOString() ?? null,
        items: s.packages.flatMap((p) => p.items.map((i) => ({ title: i.orderItem.titleSnapshot, quantity: i.quantity }))),
        events: s.trackingEvents.map((e) => ({ code: e.code, label: e.label, at: e.occurredAt.toISOString() })),
      })),
    };
  }

  @ApiBearerAuth()
  @Get('seller/pickups')
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerPickups', summary: 'Mes collectes : créneaux et statut' })
  async sellerPickups(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    const rows = await this.prisma.client.pickupRequest.findMany({ where: { sellerId }, include: { subOrder: true, items: { include: { orderItem: true } } }, orderBy: { id: 'desc' }, take: 100 });
    return rows.map((p) => ({
      id: p.publicId, subOrder: p.subOrder.subOrderNumber, status: p.status, windowStart: p.windowStart?.toISOString() ?? null, windowEnd: p.windowEnd?.toISOString() ?? null, pickedUpAt: p.pickedUpAt?.toISOString() ?? null,
      items: p.items.map((i) => ({ title: i.orderItem.titleSnapshot, quantity: i.qtyExpected, qcStatus: i.qcStatus, qcNote: i.qcNote })),
    }));
  }
}
