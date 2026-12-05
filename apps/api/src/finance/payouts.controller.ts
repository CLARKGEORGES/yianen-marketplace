import { BadRequestException, Controller, Delete, Get, Headers, HttpCode, HttpStatus, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { payoutMethodSchema, payoutPaidSchema, payoutRequestSchema, reasonSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, RequireSellerPermission, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { RateLimit } from '../security/rate-limit';
import { SellerContext } from '../sellers/seller-context';
import { PayoutService } from './payout.service';
import { payoutMethodView, payoutView, walletView } from './views';

const idPipe = new ZodPipe(ulidSchema);
const page = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().min(1).max(100).default(30) });
const adminPayouts = page.extend({ status: z.enum(['REQUESTED', 'PREPARED', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'CANCELLED']).optional() });
const KEY = /^[A-Za-z0-9-]{16,64}$/;

/** Espace vendeur : soldes, mouvements, commissions, retenues, moyens et demandes de reversement. */
@ApiTags('Vendeur — finances')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Seller-Id', required: false, description: 'Boutique visée si l’utilisateur en gère plusieurs' })
@Controller('seller/finance')
export class SellerFinanceController {
  constructor(private readonly ctx: SellerContext, private readonly prisma: PrismaService, private readonly payouts: PayoutService, private readonly audit: AuditService) {}

  @Get('wallet')
  @RequireSellerPermission('seller:finance:read')
  @ApiOperation({ operationId: 'sellerWallet', summary: 'Mes soldes : en attente, disponible, bloqué, reversé, dette' })
  async wallet(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:finance:read', req);
    const [w, open] = await Promise.all([
      this.prisma.client.sellerWallet.findUnique({ where: { sellerId } }),
      this.prisma.client.sellerPayout.aggregate({ where: { sellerId, status: { in: ['REQUESTED', 'PREPARED', 'APPROVED', 'PROCESSING'] } }, _sum: { amount: true } }),
    ]);
    return { ...walletView(w), payoutsInProgress: open._sum.amount?.toFixed(0) ?? '0' };
  }

  @Get('entries')
  @RequireSellerPermission('seller:finance:read')
  @ApiOperation({ operationId: 'sellerWalletEntries', summary: 'Mouvements de mes soldes (issus du grand livre)' })
  async entries(@CurrentUser() u: AuthUser, @ZQuery(page) q: z.output<typeof page>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:finance:read', req);
    const [rows, total] = await Promise.all([
      this.prisma.client.walletEntry.findMany({ where: { sellerId }, include: { journalEntry: true }, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.walletEntry.count({ where: { sellerId } }),
    ]);
    return { data: rows.map((e) => ({ bucket: e.bucket, amount: e.amount.toFixed(0), eventType: e.journalEntry.eventType, description: e.journalEntry.description, at: e.createdAt.toISOString() })), page: q.page, perPage: q.perPage, total };
  }

  @Get('commissions')
  @RequireSellerPermission('seller:finance:read')
  @ApiOperation({ operationId: 'sellerCommissions', summary: 'Commission prélevée ligne par ligne (taux et règle figés à la commande)' })
  async commissions(@CurrentUser() u: AuthUser, @ZQuery(page) q: z.output<typeof page>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:finance:read', req);
    const where = { orderItem: { subOrder: { sellerId, status: { not: 'AWAITING_PAYMENT' as const } } } };
    const [rows, total] = await Promise.all([
      this.prisma.client.orderItemCommission.findMany({ where, include: { orderItem: { include: { subOrder: true } } }, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.orderItemCommission.count({ where }),
    ]);
    return {
      data: rows.map((c) => ({
        subOrder: c.orderItem.subOrder.subOrderNumber, item: c.orderItem.titleSnapshot, quantity: c.orderItem.quantity, type: c.entryType, base: c.baseAmount.toFixed(0),
        ratePercent: c.ratePercent.toString(), commission: c.commissionAmount.toFixed(0), sellerNet: c.sellerNetAmount.toFixed(0), ruleType: c.ruleType, at: c.calculatedAt.toISOString(),
      })), page: q.page, perPage: q.perPage, total,
    };
  }

  @Get('holds')
  @RequireSellerPermission('seller:finance:read')
  @ApiOperation({ operationId: 'sellerHolds', summary: 'Retenues sur mes fonds et leurs motifs' })
  async holds(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:finance:read', req);
    const rows = await this.prisma.client.payoutHold.findMany({ where: { sellerId }, include: { orderItem: true, subOrder: true }, orderBy: { id: 'desc' }, take: 200 });
    return rows.map((h) => ({ id: h.publicId, subOrder: h.subOrder?.subOrderNumber ?? null, item: h.orderItem?.titleSnapshot ?? null, amount: h.amount.toFixed(0), reasonType: h.reasonType, reasonText: h.reasonText, status: h.status, createdAt: h.createdAt.toISOString(), releasedAt: h.releasedAt?.toISOString() ?? null }));
  }

  @Get('eligibilities')
  @RequireSellerPermission('seller:finance:read')
  @ApiOperation({ operationId: 'sellerEligibilities', summary: 'Fonds par ligne livrée : date de disponibilité et statut' })
  async eligibilities(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:finance:read', req);
    const rows = await this.prisma.client.payoutEligibility.findMany({ where: { sellerId }, include: { orderItem: { include: { subOrder: true } } }, orderBy: { id: 'desc' }, take: 200 });
    return rows.map((e) => ({ subOrder: e.orderItem.subOrder.subOrderNumber, item: e.orderItem.titleSnapshot, net: e.grossNetAmount.toFixed(0), eligibleAt: e.eligibleAt.toISOString(), status: e.status, eligible: e.eligibleAmount.toFixed(0), blocked: e.blockedAmount.toFixed(0), paymentReconciled: e.paymentReconciled }));
  }

  @Get('payout-methods')
  @RequireSellerPermission('seller:payouts:request')
  @ApiOperation({ operationId: 'sellerPayoutMethods', summary: 'Mes moyens de reversement (numéros masqués)' })
  async methods(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:payouts:request', req);
    return (await this.prisma.client.sellerPayoutMethod.findMany({ where: { sellerId, status: { not: 'DISABLED' } }, orderBy: { id: 'asc' } })).map(payoutMethodView);
  }

  @Post('payout-methods')
  @RequireSellerPermission('seller:payouts:request')
  @RateLimit({ name: 'payout-method', limit: 10, windowSeconds: 3600, by: ['ip'] })
  @ApiOperation({ operationId: 'sellerPayoutMethodAdd', summary: 'Ajouter un moyen (vérifié par la finance, utilisable après le délai de sécurité)' })
  @ApiZodBody(payoutMethodSchema)
  async addMethod(@CurrentUser() u: AuthUser, @ZBody(payoutMethodSchema) b: z.output<typeof payoutMethodSchema>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:payouts:request', req);
    const m = await this.payouts.addMethod(sellerId, b);
    await this.audit.log({ action: 'payout_methods.added', resourceType: 'seller_payout_method', resourceId: m.publicId, actorId: u.userId, after: { method: b.method, last4: m.accountLast4 }, client: clientInfo(req) });
    return payoutMethodView(m);
  }

  @Delete('payout-methods/:id')
  @RequireSellerPermission('seller:payouts:request')
  @ApiOperation({ operationId: 'sellerPayoutMethodDisable', summary: 'Désactiver un moyen de reversement' })
  async disableMethod(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:payouts:request', req);
    await this.payouts.disableMethod(sellerId, id);
    await this.audit.log({ action: 'payout_methods.disabled', resourceType: 'seller_payout_method', resourceId: id, actorId: u.userId, client: clientInfo(req) });
    return { status: 'DISABLED' };
  }

  @Get('payouts')
  @RequireSellerPermission('seller:finance:read')
  @ApiOperation({ operationId: 'sellerPayoutsList', summary: 'Mes reversements' })
  async list(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:finance:read', req);
    return (await this.prisma.client.sellerPayout.findMany({ where: { sellerId }, include: { payoutMethod: true }, orderBy: { id: 'desc' }, take: 100 })).map(payoutView);
  }

  @Post('payouts')
  @RequireSellerPermission('seller:payouts:request')
  @RateLimit({ name: 'payout-request', limit: 20, windowSeconds: 3600, by: ['ip'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Identifiant unique de la demande (16 à 64 caractères)' })
  @ApiOperation({ operationId: 'sellerPayoutRequest', summary: 'Demander un reversement (≤ disponible − reversements en cours − dette)' })
  @ApiZodBody(payoutRequestSchema)
  async request(@CurrentUser() u: AuthUser, @ZBody(payoutRequestSchema) b: z.output<typeof payoutRequestSchema>, @Req() req: Request, @Headers('idempotency-key') key?: string) {
    if (!key || !KEY.test(key)) throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'En-tête Idempotency-Key obligatoire (16 à 64 caractères)' });
    const sellerId = await this.ctx.sellerId(u, 'seller:payouts:request', req);
    const p = await this.payouts.request(sellerId, u.userId, b, key);
    await this.audit.log({ action: 'payouts.requested', resourceType: 'seller_payout', resourceId: p.publicId, actorId: u.userId, after: b, client: clientInfo(req) });
    return payoutView(p);
  }

  @Post('payouts/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireSellerPermission('seller:payouts:request')
  @ApiOperation({ operationId: 'sellerPayoutCancel', summary: 'Annuler une demande non encore traitée' })
  async cancel(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:payouts:request', req);
    await this.payouts.cancelBySeller(sellerId, id);
    return { status: 'CANCELLED' };
  }
}

@ApiTags('Administration — reversements')
@ApiBearerAuth()
@Controller('admin')
export class AdminPayoutsController {
  constructor(private readonly prisma: PrismaService, private readonly payouts: PayoutService, private readonly audit: AuditService) {}

  @Get('payouts')
  @RequirePermissions('payouts:read')
  @ApiOperation({ operationId: 'adminPayoutsList', summary: 'Reversements' })
  async list(@ZQuery(adminPayouts) q: z.output<typeof adminPayouts>) {
    const where = { status: q.status };
    const [rows, total] = await Promise.all([
      this.prisma.client.sellerPayout.findMany({ where, include: { payoutMethod: true, seller: { include: { store: true } } }, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.sellerPayout.count({ where }),
    ]);
    return { data: rows.map((p) => ({ ...payoutView(p), seller: { id: p.seller.publicId, store: p.seller.store?.name ?? null } })), page: q.page, perPage: q.perPage, total };
  }

  @Get('payouts/:id')
  @RequirePermissions('payouts:read')
  @ApiOperation({ operationId: 'adminPayoutGet', summary: 'Détail d’un reversement, avec le solde du vendeur' })
  async get(@Param('id', idPipe) id: string) {
    const p = await this.prisma.client.sellerPayout.findUnique({ where: { publicId: id }, include: { payoutMethod: true, seller: { include: { store: true } }, transactions: { orderBy: { attemptNo: 'asc' } } } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Reversement introuvable' });
    return {
      ...payoutView(p), seller: { id: p.seller.publicId, store: p.seller.store?.name ?? null, status: p.seller.status },
      wallet: walletView(await this.prisma.client.sellerWallet.findUnique({ where: { sellerId: p.sellerId } })),
      attempts: p.transactions.map((t) => ({ attempt: t.attemptNo, status: t.status, at: t.createdAt.toISOString() })),
    };
  }

  private async act(u: AuthUser, req: Request, id: string, action: string, fn: () => Promise<unknown>, after?: unknown) {
    await fn();
    await this.audit.log({ action: `payouts.${action}`, resourceType: 'seller_payout', resourceId: id, actorId: u.userId, after, client: clientInfo(req) });
    const p = await this.prisma.client.sellerPayout.findUniqueOrThrow({ where: { publicId: id }, include: { payoutMethod: true } });
    return payoutView(p);
  }

  @Post('payouts/:id/prepare')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payouts:prepare')
  @ApiOperation({ operationId: 'adminPayoutPrepare', summary: 'Préparer (contrôle du solde et du moyen)' })
  prepare(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    return this.act(u, req, id, 'prepared', () => this.payouts.prepare(id, u.userId));
  }

  @Post('payouts/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payouts:approve')
  @ApiOperation({ operationId: 'adminPayoutApprove', summary: 'Approuver (autre personne que le préparateur)' })
  approve(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    return this.act(u, req, id, 'approved', () => this.payouts.approve(id, u.userId));
  }

  @Post('payouts/:id/mark-paid')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payouts:execute')
  @ApiOperation({ operationId: 'adminPayoutMarkPaid', summary: 'Constater l’exécution (référence opérateur obligatoire) — écriture comptable' })
  @ApiZodBody(payoutPaidSchema)
  markPaid(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(payoutPaidSchema) b: z.output<typeof payoutPaidSchema>, @Req() req: Request) {
    return this.act(u, req, id, 'paid', () => this.payouts.markPaid(id, u.userId, b), b);
  }

  @Post('payouts/:id/fail')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payouts:execute')
  @ApiOperation({ operationId: 'adminPayoutFail', summary: 'Échec ou refus (motif obligatoire) — aucun nouvel envoi automatique' })
  @ApiZodBody(reasonSchema)
  fail(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(reasonSchema) b: z.output<typeof reasonSchema>, @Req() req: Request) {
    return this.act(u, req, id, 'failed', () => this.payouts.fail(id, u.userId, b.reason), b);
  }

  @Get('payout-methods/pending')
  @RequirePermissions('payouts:prepare')
  @ApiOperation({ operationId: 'adminPayoutMethodsPending', summary: 'Moyens de reversement à vérifier' })
  async pendingMethods() {
    const rows = await this.prisma.client.sellerPayoutMethod.findMany({ where: { status: 'PENDING_VERIFICATION' }, include: { seller: { include: { store: true } } }, orderBy: { id: 'asc' }, take: 200 });
    return rows.map((m) => ({ ...payoutMethodView(m), seller: { id: m.seller.publicId, legalName: m.seller.legalName, store: m.seller.store?.name ?? null } }));
  }

  @Post('payout-methods/:id/reveal')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payouts:prepare')
  @ApiOperation({ operationId: 'adminPayoutMethodReveal', summary: 'Afficher le numéro complet pour vérification (accès journalisé)' })
  async reveal(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const m = await this.prisma.client.sellerPayoutMethod.findUnique({ where: { publicId: id } });
    if (!m) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Moyen de reversement introuvable' });
    await this.audit.log({ action: 'payout_methods.revealed', resourceType: 'seller_payout_method', resourceId: id, actorId: u.userId, client: clientInfo(req) });
    return { accountIdentifier: this.payouts.reveal(m.accountIdentifierEnc) };
  }

  @Post('payout-methods/:id/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payouts:prepare')
  @ApiOperation({ operationId: 'adminPayoutMethodVerify', summary: 'Valider un moyen de reversement (titulaire contrôlé)' })
  async verify(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const m = await this.payouts.verifyMethod(id);
    await this.audit.log({ action: 'payout_methods.verified', resourceType: 'seller_payout_method', resourceId: m.publicId, actorId: u.userId, client: clientInfo(req) });
    return { status: 'ACTIVE' };
  }
}
