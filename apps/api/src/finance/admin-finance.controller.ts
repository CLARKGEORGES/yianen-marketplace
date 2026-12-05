import { Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { createHold, releaseHold, verifyWallets } from '@yianen/commerce';
import { dec } from '@yianen/domain';
import { holdCreateSchema, reasonSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { financeCall } from './finance-errors';
import { walletView } from './views';

const idPipe = new ZodPipe(ulidSchema);
const journalQuery = z.object({
  eventType: z.string().max(64).optional(), sellerId: ulidSchema.optional(), orderId: ulidSchema.optional(),
  page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().min(1).max(100).default(50),
});
const holdsQuery = z.object({ sellerId: ulidSchema.optional(), status: z.enum(['ACTIVE', 'RELEASED', 'CONVERTED']).optional() });

@ApiTags('Administration — finance')
@ApiBearerAuth()
@Controller('admin/finance')
export class AdminFinanceController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async sellerId(publicId?: string) {
    if (!publicId) return undefined;
    const s = await this.prisma.client.seller.findUnique({ where: { publicId } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Vendeur introuvable' });
    return s.id;
  }

  @Get('journal')
  @RequirePermissions('finance:read')
  @ApiOperation({ operationId: 'adminFinanceJournal', summary: 'Grand livre : écritures et lignes (lecture seule)' })
  async journal(@ZQuery(journalQuery) q: z.output<typeof journalQuery>) {
    const sellerId = await this.sellerId(q.sellerId);
    const orderId = q.orderId ? (await this.prisma.client.order.findUnique({ where: { publicId: q.orderId } }))?.id ?? 0n : undefined;
    const where = { eventType: q.eventType, ...(sellerId || orderId !== undefined ? { lines: { some: { sellerId, orderId } } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.client.journalEntry.findMany({ where, include: { lines: { include: { account: true, seller: { select: { publicId: true } } } } }, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage }),
      this.prisma.client.journalEntry.count({ where }),
    ]);
    return {
      data: rows.map((e) => ({
        id: e.publicId, date: e.entryDate.toISOString(), eventType: e.eventType, description: e.description, ref: e.refType ? { type: e.refType, id: e.refId?.toString() ?? null } : null,
        lines: e.lines.map((l) => ({ account: l.account.code, label: l.account.name, debit: l.debit.toFixed(0), credit: l.credit.toFixed(0), seller: l.seller?.publicId ?? null })),
      })),
      page: q.page, perPage: q.perPage, total,
    };
  }

  @Get('trial-balance')
  @RequirePermissions('finance:read')
  @ApiOperation({ operationId: 'adminFinanceTrialBalance', summary: 'Balance générale par compte (total débits = total crédits)' })
  async trialBalance() {
    const rows = await this.prisma.client.$queryRaw<{ code: string; name: string; type: string; normal_side: string; d: string | null; c: string | null }[]>`
      SELECT a.code, a.name, a.type, a.normal_side, CAST(SUM(l.debit) AS CHAR) d, CAST(SUM(l.credit) AS CHAR) c
      FROM financial_accounts a LEFT JOIN journal_entry_lines l ON l.account_id = a.id GROUP BY a.id ORDER BY a.code`;
    let debit = dec(0);
    let credit = dec(0);
    const accounts = rows.map((r) => {
      const d = dec(r.d ?? 0);
      const c = dec(r.c ?? 0);
      debit = debit.plus(d); credit = credit.plus(c);
      return { code: r.code, name: r.name, type: r.type, debit: d.toFixed(0), credit: c.toFixed(0), balance: (r.normal_side === 'DEBIT' ? d.minus(c) : c.minus(d)).toFixed(0) };
    });
    return { accounts, totals: { debit: debit.toFixed(0), credit: credit.toFixed(0), balanced: debit.equals(credit) } };
  }

  @Get('sellers/:sellerId/wallet')
  @RequirePermissions('finance:read')
  @ApiOperation({ operationId: 'adminSellerWallet', summary: 'Portefeuille d’un vendeur' })
  async wallet(@Param('sellerId', idPipe) sellerPublicId: string) {
    const id = (await this.sellerId(sellerPublicId))!;
    return walletView(await this.prisma.client.sellerWallet.findUnique({ where: { sellerId: id } }));
  }

  @Get('wallets/verification')
  @RequirePermissions('finance:read')
  @ApiOperation({ operationId: 'adminWalletsVerify', summary: 'Contrôle : portefeuilles = grand livre (écarts listés)' })
  async verify() {
    return verifyWallets(this.prisma.client);
  }

  @Get('holds')
  @RequirePermissions('finance:read')
  @ApiOperation({ operationId: 'adminHoldsList', summary: 'Retenues sur fonds vendeurs' })
  async holds(@ZQuery(holdsQuery) q: z.output<typeof holdsQuery>) {
    const sellerId = await this.sellerId(q.sellerId);
    const rows = await this.prisma.client.payoutHold.findMany({ where: { sellerId, status: q.status }, include: { orderItem: true, seller: true }, orderBy: { id: 'desc' }, take: 200 });
    return rows.map((h) => ({
      id: h.publicId, seller: h.seller.publicId, orderItemId: h.orderItem?.publicId ?? null, amount: h.amount.toFixed(0), reasonType: h.reasonType, reasonText: h.reasonText,
      status: h.status, createdAt: h.createdAt.toISOString(), releasedAt: h.releasedAt?.toISOString() ?? null, releaseReason: h.releaseReason,
    }));
  }

  @Post('holds')
  @RequirePermissions('holds:create')
  @ApiOperation({ operationId: 'adminHoldCreate', summary: 'Bloquer des fonds sur une ligne de commande (limité au net de la ligne)' })
  @ApiZodBody(holdCreateSchema)
  async createHold(@CurrentUser() u: AuthUser, @ZBody(holdCreateSchema) b: z.output<typeof holdCreateSchema>, @Req() req: Request) {
    const item = await this.prisma.client.orderItem.findUnique({ where: { publicId: b.orderItemId } });
    if (!item) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Ligne de commande introuvable' });
    const hold = await financeCall(() => this.prisma.client.$transaction((tx) => createHold(tx, { orderItemId: item.id, amount: b.amount, reasonType: b.reasonType, reasonText: b.reasonText, createdBy: u.userId })));
    await this.audit.log({ action: 'holds.created', resourceType: 'payout_hold', resourceId: hold.publicId, actorId: u.userId, after: b, client: clientInfo(req) });
    return { id: hold.publicId, status: hold.status };
  }

  @Post('holds/:id/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('holds:release')
  @ApiOperation({ operationId: 'adminHoldRelease', summary: 'Lever une retenue (motif obligatoire)' })
  @ApiZodBody(reasonSchema)
  async releaseHold(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(reasonSchema) b: z.output<typeof reasonSchema>, @Req() req: Request) {
    await financeCall(() => this.prisma.client.$transaction((tx) => releaseHold(tx, id, u.userId, b.reason)));
    await this.audit.log({ action: 'holds.released', resourceType: 'payout_hold', resourceId: id, actorId: u.userId, after: b, client: clientInfo(req) });
    return { status: 'RELEASED' };
  }
}
