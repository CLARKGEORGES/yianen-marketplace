import { Controller, ForbiddenException, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { sum } from '@yianen/domain';
import { CurrentUser, RequireSellerPermission, type AuthUser } from '../access/decorators';
import { PrismaService } from '../infra/prisma.service';
import { SellerContext } from '../sellers/seller-context';

const DAY = 86_400_000;
const OPEN_DISPUTES = ['OPEN', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'UNDER_REVIEW'] as const;
/** Résultat d'un groupBy par statut → { STATUT: nombre } (paramètre `unknown` : évite l'inférence contextuelle de Prisma). */
const countBy = (rows: unknown): Record<string, number> => Object.fromEntries((rows as { status: string; _count: { _all: number } }[]).map((r) => [r.status, r._count._all]));

/**
 * Tableaux de bord : uniquement des agrégats calculés en base (aucune donnée fictive) ;
 * chaque bloc du back-office n'est renvoyé qu'aux personnes ayant la permission correspondante.
 */
@ApiTags('Tableaux de bord')
@ApiBearerAuth()
@Controller()
export class DashboardsController {
  constructor(private readonly prisma: PrismaService, private readonly ctx: SellerContext) {}

  @Get('seller/dashboard')
  @ApiHeader({ name: 'X-Seller-Id', required: false })
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerDashboard', summary: 'Mon activité : commandes à traiter, catalogue, stock bas, ventes 30 j, soldes' })
  async seller(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    const db = this.prisma.client;
    const since = new Date(Date.now() - 30 * DAY);
    const [orders, products, lowStock, recent, disputes, pickups] = await Promise.all([
      db.subOrder.groupBy({ by: ['status'], where: { sellerId }, _count: { _all: true } }),
      db.product.groupBy({ by: ['status'], where: { sellerId, status: { not: 'ARCHIVED' } }, _count: { _all: true } }),
      db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM inventory i JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
        WHERE p.seller_id = ${sellerId} AND p.status <> 'ARCHIVED' AND v.is_active = 1 AND (i.on_hand - i.reserved) <= GREATEST(i.low_stock_threshold, 0)`,
      db.subOrder.findMany({ where: { sellerId, createdAt: { gte: since }, status: { notIn: ['AWAITING_PAYMENT', 'REJECTED_BY_SELLER', 'CANCELLED'] } }, select: { itemsSubtotal: true, createdAt: true } }),
      db.dispute.count({ where: { subOrder: { sellerId }, status: { in: [...OPEN_DISPUTES] } } }),
      db.pickupRequest.count({ where: { subOrder: { sellerId }, status: { in: ['REQUESTED', 'SCHEDULED', 'ASSIGNED'] } } }),
    ]);
    const byDay = new Map<string, string[]>();
    for (const r of recent) {
      const d = r.createdAt.toISOString().slice(0, 10);
      byDay.set(d, [...(byDay.get(d) ?? []), r.itemsSubtotal.toString()]);
    }
    let wallet = null;
    try {
      const fid = await this.ctx.sellerId(u, 'seller:finance:read', req);
      const w = await db.sellerWallet.findUnique({ where: { sellerId: fid } });
      wallet = { pending: w?.pendingAmount.toFixed(0) ?? '0', available: w?.availableAmount.toFixed(0) ?? '0', blocked: w?.blockedAmount.toFixed(0) ?? '0', debt: w?.debtAmount.toFixed(0) ?? '0' };
    } catch { /* membre sans accès aux finances */ }
    return {
      orders: countBy(orders), products: countBy(products), lowStock: Number(lowStock[0]?.n ?? 0), openDisputes: disputes, pendingPickups: pickups,
      sales30d: { orders: recent.length, amount: sum(recent.map((r) => r.itemsSubtotal.toString())).toFixed(0), byDay: [...byDay].sort().map(([day, a]) => ({ day, amount: sum(a).toFixed(0) })) },
      wallet,
    };
  }

  @Get('admin/dashboard')
  @ApiOperation({ operationId: 'adminDashboard', summary: 'Files d’attente et indicateurs du back-office (selon mes permissions)' })
  async admin(@CurrentUser() u: AuthUser) {
    const can = (p: string) => u.access.platform.includes(p);
    if (!u.access.platform.length) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Accès réservé au personnel YIANEN' });
    const db = this.prisma.client;
    const today = new Date(Date.now() - DAY);
    const out: Record<string, unknown> = {};
    if (can('sellers:read')) out.sellers = countBy(await db.seller.groupBy({ by: ['status'], _count: { _all: true }, orderBy: { status: 'asc' } }));
    if (can('products:moderate')) out.productsPendingReview = await db.product.count({ where: { status: 'PENDING_REVIEW' } });
    if (can('orders:read')) {
      const orders = await db.order.findMany({ where: { placedAt: { gte: today }, status: { notIn: ['PENDING_PAYMENT', 'PAYMENT_FAILED', 'EXPIRED', 'CANCELLED'] } }, select: { grandTotal: true } });
      out.orders24h = { count: orders.length, amount: sum(orders.map((o) => o.grandTotal.toString())).toFixed(0) };
      out.subOrders = countBy(await db.subOrder.groupBy({ by: ['status'], where: { status: { in: ['PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'AT_HUB', 'QC_FAILED', 'DELIVERY_FAILED'] } }, _count: { _all: true }, orderBy: { status: 'asc' } }));
    }
    if (can('payouts:read')) {
      out.payouts = countBy(await db.sellerPayout.groupBy({ by: ['status'], where: { status: { in: ['REQUESTED', 'PREPARED', 'APPROVED'] } }, _count: { _all: true }, orderBy: { status: 'asc' } }));
      out.payoutMethodsPending = await db.sellerPayoutMethod.count({ where: { status: 'PENDING_VERIFICATION' } });
    }
    if (can('logistics:operate')) {
      out.pickupsToSchedule = await db.pickupRequest.count({ where: { status: 'REQUESTED' } });
      out.shipmentsActive = countBy(await db.shipment.groupBy({ by: ['status'], where: { status: { in: ['PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'FAILED_ATTEMPT', 'RETURNING'] } }, _count: { _all: true }, orderBy: { status: 'asc' } }));
    }
    if (can('cod:remit')) out.cash = countBy(await db.cashCollection.groupBy({ by: ['status'], where: { status: { in: ['COLLECTED', 'REMITTED', 'DISCREPANCY'] } }, _count: { _all: true }, orderBy: { status: 'asc' } }));
    if (can('tickets:handle')) out.openDisputes = await db.dispute.count({ where: { status: { in: [...OPEN_DISPUTES] } } });
    if (can('commission_rules:read')) out.commissionRulesPending = await db.commissionRule.count({ where: { status: 'PENDING_APPROVAL' } });
    if (can('delivery_config:read')) out.rateCardsPending = await db.deliveryRateCard.count({ where: { status: 'PENDING_APPROVAL' } });
    return out;
  }
}
