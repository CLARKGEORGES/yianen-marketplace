import { Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { disputeDecisionSchema, disputeMessageSchema, disputeOpenSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, RequireSellerPermission, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { financeCall } from '../finance/finance-errors';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { SellerContext } from '../sellers/seller-context';
import { DisputesService, REASON_LABELS } from './disputes.service';

const idPipe = new ZodPipe(ulidSchema);
const listQuery = z.object({ status: z.enum(['OPEN', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'UNDER_REVIEW', 'RESOLVED_CUSTOMER', 'RESOLVED_SELLER', 'CLOSED']).optional() });
type Row = { publicId: string; status: string; reason: string; amountInDispute: { toFixed: (n: number) => string }; createdAt: Date; order: { orderNumber: string }; subOrder: { subOrderNumber: string; seller: { store: { name: string } | null } } | null };
const row = (d: Row) => ({ id: d.publicId, status: d.status, reason: REASON_LABELS[d.reason] ?? d.reason, amount: d.amountInDispute.toFixed(0), order: d.order.orderNumber, subOrder: d.subOrder?.subOrderNumber ?? null, store: d.subOrder?.seller.store?.name ?? null, createdAt: d.createdAt.toISOString() });
const listInclude = { order: { select: { orderNumber: true } }, subOrder: { select: { subOrderNumber: true, seller: { select: { store: { select: { name: true } } } } } } } as const;

@ApiTags('Litiges')
@ApiBearerAuth()
@Controller()
export class DisputesController {
  constructor(private readonly disputes: DisputesService, private readonly prisma: PrismaService, private readonly ctx: SellerContext, private readonly audit: AuditService) {}

  // ---------- Client
  @Post('me/orders/:id/disputes')
  @ApiOperation({ operationId: 'meDisputeOpen', summary: 'Ouvrir un litige sur une boutique livrée (fonds du vendeur bloqués)' })
  @ApiZodBody(disputeOpenSchema)
  async open(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(disputeOpenSchema) b: z.output<typeof disputeOpenSchema>) {
    return { id: await financeCall(() => this.disputes.open(u.userId, id, b)) };
  }

  @Get('me/disputes')
  @ApiOperation({ operationId: 'meDisputes', summary: 'Mes litiges' })
  async mine(@CurrentUser() u: AuthUser) {
    return (await this.prisma.client.dispute.findMany({ where: { order: { userId: u.userId } }, include: listInclude, orderBy: { id: 'desc' }, take: 100 })).map(row);
  }

  @Get('me/disputes/:id')
  @ApiOperation({ operationId: 'meDisputeGet', summary: 'Détail et échanges d’un de mes litiges' })
  async mineOne(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string) {
    return this.disputes.view(await this.disputes.get(id, { userId: u.userId }), 'CUSTOMER');
  }

  @Post('me/disputes/:id/messages')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'meDisputeMessage', summary: 'Répondre dans un litige' })
  @ApiZodBody(disputeMessageSchema)
  async customerMessage(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(disputeMessageSchema) b: z.output<typeof disputeMessageSchema>) {
    await this.disputes.message(id, { userId: u.userId, role: 'CUSTOMER' }, b.body);
    return { status: 'ok' };
  }

  // ---------- Vendeur
  @Get('seller/disputes')
  @ApiHeader({ name: 'X-Seller-Id', required: false })
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerDisputes', summary: 'Litiges sur mes ventes' })
  async sellerList(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    return (await this.prisma.client.dispute.findMany({ where: { subOrder: { sellerId } }, include: listInclude, orderBy: { id: 'desc' }, take: 100 })).map(row);
  }

  @Get('seller/disputes/:id')
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerDisputeGet', summary: 'Détail d’un litige' })
  async sellerOne(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    return this.disputes.view(await this.disputes.get(id, { sellerId }), 'SELLER');
  }

  @Post('seller/disputes/:id/messages')
  @HttpCode(HttpStatus.OK)
  @RequireSellerPermission('seller:orders:manage')
  @ApiOperation({ operationId: 'sellerDisputeMessage', summary: 'Répondre (le support est alors invité à trancher)' })
  @ApiZodBody(disputeMessageSchema)
  async sellerMessage(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(disputeMessageSchema) b: z.output<typeof disputeMessageSchema>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:orders:manage', req);
    await this.disputes.message(id, { userId: u.userId, role: 'SELLER', sellerId }, b.body);
    return { status: 'ok' };
  }

  // ---------- Support
  @Get('admin/disputes')
  @RequirePermissions('tickets:handle')
  @ApiOperation({ operationId: 'adminDisputes', summary: 'Litiges' })
  async adminList(@ZQuery(listQuery) q: z.output<typeof listQuery>) {
    return (await this.prisma.client.dispute.findMany({ where: { status: q.status }, include: listInclude, orderBy: { id: 'desc' }, take: 300 })).map(row);
  }

  @Get('admin/disputes/:id')
  @RequirePermissions('tickets:handle')
  @ApiOperation({ operationId: 'adminDisputeGet', summary: 'Litige : échanges, montants, retenues' })
  async adminOne(@Param('id', idPipe) id: string) {
    return this.disputes.view(await this.disputes.get(id, {}), 'AGENT');
  }

  @Post('admin/disputes/:id/messages')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('tickets:handle')
  @ApiOperation({ operationId: 'adminDisputeMessage', summary: 'Message du support' })
  @ApiZodBody(disputeMessageSchema)
  async agentMessage(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(disputeMessageSchema) b: z.output<typeof disputeMessageSchema>) {
    await this.disputes.message(id, { userId: u.userId, role: 'AGENT' }, b.body);
    return { status: 'ok' };
  }

  @Post('admin/disputes/:id/decide')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('disputes:decide')
  @ApiOperation({ operationId: 'adminDisputeDecide', summary: 'Trancher (motivé) ; en faveur du vendeur, les fonds sont libérés' })
  @ApiZodBody(disputeDecisionSchema)
  async decide(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(disputeDecisionSchema) b: z.output<typeof disputeDecisionSchema>, @Req() req: Request) {
    const r = await financeCall(() => this.disputes.decide(id, u.userId, b));
    await this.audit.log({ action: 'disputes.decided', resourceType: 'dispute', resourceId: id, actorId: u.userId, after: b, client: clientInfo(req) });
    return r;
  }
}
