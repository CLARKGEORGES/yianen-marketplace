import { Controller, Get, Headers, HttpCode, HttpStatus, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { cancelSchema, checkoutPreviewSchema, checkoutSchema, subOrderActionSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, RequireSellerPermission, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { RateLimit } from '../security/rate-limit';
import { SellerContext } from '../sellers/seller-context';
import { CheckoutService } from './checkout.service';
import { OrderLifecycleService } from './order-lifecycle.service';
import { adminOrderView, customerOrderView, orderInclude, sellerSubOrderView } from './order-views';

const idPipe = new ZodPipe(ulidSchema);
const page = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().min(1).max(50).default(20) });
const sellerList = page.extend({ status: z.enum(['PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'CANCELLED', 'REJECTED_BY_SELLER']).optional() });
const adminList = page.extend({ status: z.enum(['PENDING_PAYMENT', 'PAYMENT_FAILED', 'EXPIRED', 'CANCELLED', 'PAID', 'PROCESSING', 'PARTIALLY_DELIVERED', 'COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED']).optional(), number: z.string().trim().max(40).optional() });

@ApiTags('Mon compte — commandes')
@ApiBearerAuth()
@Controller('me')
export class CustomerOrdersController {
  constructor(private readonly checkoutSvc: CheckoutService, private readonly lifecycle: OrderLifecycleService, private readonly prisma: PrismaService) {}

  @Post('checkout/preview')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'checkout-preview', limit: 120, windowSeconds: 60, by: ['ip'] })
  @ApiOperation({ operationId: 'checkoutPreview', summary: 'Récapitulatif recalculé : articles, livraison détaillée, remise, total' })
  @ApiZodBody(checkoutPreviewSchema)
  preview(@CurrentUser() u: AuthUser, @ZBody(checkoutPreviewSchema) b: z.output<typeof checkoutPreviewSchema>) {
    return this.checkoutSvc.preview(u.userId, b);
  }

  @Post('checkout')
  @RateLimit({ name: 'checkout', limit: 30, windowSeconds: 60, by: ['ip'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Identifiant unique de la tentative (16 à 64 caractères)' })
  @ApiOperation({ operationId: 'checkout', summary: 'Passer la commande (idempotent) — refusée si le total a changé' })
  @ApiZodBody(checkoutSchema)
  checkout(@CurrentUser() u: AuthUser, @ZBody(checkoutSchema) b: z.output<typeof checkoutSchema>, @Headers('idempotency-key') key?: string) {
    return this.checkoutSvc.checkout(u.userId, b, key);
  }

  @Get('orders')
  @ApiOperation({ operationId: 'meOrdersList', summary: 'Mes commandes' })
  async list(@CurrentUser() u: AuthUser, @ZQuery(page) q: z.output<typeof page>) {
    const [rows, total] = await Promise.all([
      this.prisma.client.order.findMany({ where: { userId: u.userId }, include: orderInclude, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.order.count({ where: { userId: u.userId } }),
    ]);
    return { data: rows.map(customerOrderView), page: q.page, perPage: q.perPage, total };
  }

  @Get('orders/:id')
  @ApiOperation({ operationId: 'meOrderGet', summary: 'Détail d’une de mes commandes' })
  async get(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    const o = await this.prisma.client.order.findFirst({ where: { publicId: id, userId: u.userId }, include: orderInclude });
    if (!o) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    return customerOrderView(o);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'meOrderCancel', summary: 'Annuler ma commande (avant acceptation par le vendeur)' })
  @ApiZodBody(cancelSchema)
  cancel(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(cancelSchema) b: z.output<typeof cancelSchema>) {
    return this.lifecycle.cancelOrder(id, { userId: u.userId }, 'CUSTOMER', u.userId, b.reason);
  }
}

@ApiTags('Vendeur — commandes')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Seller-Id', required: false, description: 'Boutique visée si l’utilisateur en gère plusieurs' })
@Controller('seller/orders')
export class SellerOrdersController {
  constructor(private readonly ctx: SellerContext, private readonly lifecycle: OrderLifecycleService, private readonly prisma: PrismaService) {}

  private include = { order: true, items: { include: { commissions: true } } } as const;

  @Get()
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerOrdersList', summary: 'Mes sous-commandes (commandes confirmées uniquement)' })
  async list(@CurrentUser() u: AuthUser, @ZQuery(sellerList) q: z.output<typeof sellerList>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    const where = { sellerId, status: q.status ?? { notIn: ['AWAITING_PAYMENT' as const] } };
    const [rows, total] = await Promise.all([
      this.prisma.client.subOrder.findMany({ where, include: this.include, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.subOrder.count({ where }),
    ]);
    return { data: rows.map(sellerSubOrderView), page: q.page, perPage: q.perPage, total };
  }

  @Get(':id')
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerOrderGet', summary: 'Détail d’une sous-commande' })
  async get(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    const s = await this.prisma.client.subOrder.findFirst({ where: { publicId: id, sellerId, status: { not: 'AWAITING_PAYMENT' } }, include: this.include });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    return sellerSubOrderView(s);
  }

  @Post(':id/actions')
  @HttpCode(HttpStatus.OK)
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerOrderAction', summary: 'Accepter, refuser (motif), préparer, marquer prête pour collecte' })
  @ApiZodBody(subOrderActionSchema)
  async act(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(subOrderActionSchema) b: z.output<typeof subOrderActionSchema>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    return this.lifecycle.sellerAction(sellerId, id, b.action, u.userId, b.reason);
  }
}

@ApiTags('Administration — commandes')
@ApiBearerAuth()
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly lifecycle: OrderLifecycleService, private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('orders:read')
  @ApiOperation({ operationId: 'adminOrdersList', summary: 'Commandes' })
  async list(@ZQuery(adminList) q: z.output<typeof adminList>) {
    const where = { ...(q.status ? { status: q.status } : {}), ...(q.number ? { orderNumber: { startsWith: q.number } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.client.order.findMany({ where, include: orderInclude, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.order.count({ where }),
    ]);
    return { data: rows.map(adminOrderView), page: q.page, perPage: q.perPage, total };
  }

  @Get(':id')
  @RequirePermissions('orders:read')
  @ApiOperation({ operationId: 'adminOrderGet', summary: 'Détail complet (commissions, historique)' })
  async get(@Param('id', idPipe) id: string) {
    const o = await this.prisma.client.order.findUnique({ where: { publicId: id }, include: orderInclude });
    if (!o) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Commande introuvable' });
    return adminOrderView(o);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('orders:cancel')
  @ApiOperation({ operationId: 'adminOrderCancel', summary: 'Annuler une commande (sous-commandes non encore collectées)' })
  @ApiZodBody(cancelSchema)
  async cancel(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(cancelSchema) b: z.output<typeof cancelSchema>, @Req() req: Request) {
    const r = await this.lifecycle.cancelOrder(id, {}, 'ADMIN', u.userId, b.reason);
    await this.audit.log({ action: 'orders.cancelled', resourceType: 'order', resourceId: id, actorId: u.userId, after: { reason: b.reason, ...r }, client: clientInfo(req) });
    return r;
  }

  @Post('sub-orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('orders:cancel')
  @ApiOperation({ operationId: 'adminSubOrderCancel', summary: 'Annuler une sous-commande' })
  @ApiZodBody(cancelSchema)
  async cancelSub(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(cancelSchema) b: z.output<typeof cancelSchema>, @Req() req: Request) {
    const r = await this.lifecycle.adminCancelSubOrder(id, u.userId, b.reason);
    await this.audit.log({ action: 'orders.sub_order_cancelled', resourceType: 'sub_order', resourceId: id, actorId: u.userId, after: { reason: b.reason }, client: clientInfo(req) });
    return r;
  }
}
