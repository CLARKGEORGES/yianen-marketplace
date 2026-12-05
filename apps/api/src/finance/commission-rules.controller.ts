import { ConflictException, Controller, ForbiddenException, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Req, UnprocessableEntityException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { CommissionRule as DbRule } from '@yianen/database';
import { computeCommission, DomainError, resolveCommissionRule } from '@yianen/domain';
import { commissionRuleSchema, reasonSchema, ulidSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe, ZQuery } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';

const idPipe = new ZodPipe(ulidSchema);
const listQuery = z.object({ status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'RETIRED']).optional(), ruleType: z.enum(['PRODUCT', 'SELLER_CATEGORY', 'CATEGORY', 'DEFAULT']).optional() });
const simulateQuery = z.object({ productId: ulidSchema, date: z.coerce.date().optional() });
type RuleInput = z.output<typeof commissionRuleSchema>;

/** Deux périodes [a, b[ se chevauchent-elles ? (fin absente = sans fin) */
const overlaps = (a1: Date, a2: Date | null, b1: Date, b2: Date | null) => (a2 === null || b1 < a2) && (b2 === null || a1 < b2);
const sameTarget = (a: DbRule, b: DbRule) => a.ruleType === b.ruleType && a.productId === b.productId && a.sellerId === b.sellerId && a.categoryId === b.categoryId;

/**
 * Règles de commission versionnées : toute création ou modification est une nouvelle version, proposée puis
 * approuvée par une autre personne ; jamais deux règles actives sur la même cible au même instant.
 */
@ApiTags('Administration — commissions')
@ApiBearerAuth()
@Controller('admin/commission-rules')
export class CommissionRulesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async view(r: DbRule) {
    const [product, seller, category] = await Promise.all([
      r.productId ? this.prisma.client.product.findUnique({ where: { id: r.productId }, select: { publicId: true, title: true } }) : null,
      r.sellerId ? this.prisma.client.seller.findUnique({ where: { id: r.sellerId }, select: { publicId: true, store: { select: { name: true } } } }) : null,
      r.categoryId ? this.prisma.client.category.findUnique({ where: { id: r.categoryId }, select: { id: true, name: true } }) : null,
    ]);
    return {
      id: r.publicId, ruleType: r.ruleType, ratePercent: r.ratePercent.toString(), status: r.status, version: r.version,
      validFrom: r.validFrom.toISOString(), validTo: r.validTo?.toISOString() ?? null, note: r.note,
      product: product ? { id: product.publicId, title: product.title } : null, seller: seller ? { id: seller.publicId, store: seller.store?.name ?? null } : null,
      category: category ? { id: category.id.toString(), name: category.name } : null,
    };
  }

  @Get()
  @RequirePermissions('commission_rules:read')
  @ApiOperation({ operationId: 'adminCommissionRulesList', summary: 'Règles de commission' })
  async list(@ZQuery(listQuery) q: z.output<typeof listQuery>) {
    const rows = await this.prisma.client.commissionRule.findMany({ where: { status: q.status, ruleType: q.ruleType }, orderBy: [{ ruleType: 'asc' }, { validFrom: 'desc' }], take: 500 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  private async target(b: RuleInput) {
    const productId = b.productId ? (await this.prisma.client.product.findUnique({ where: { publicId: b.productId } }))?.id : null;
    const sellerId = b.sellerId ? (await this.prisma.client.seller.findUnique({ where: { publicId: b.sellerId } }))?.id : null;
    const categoryId = b.categoryId ? (await this.prisma.client.category.findUnique({ where: { id: BigInt(b.categoryId) } }))?.id : null;
    if ((b.productId && !productId) || (b.sellerId && !sellerId) || (b.categoryId && !categoryId)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Produit, vendeur ou catégorie introuvable' });
    return { productId: productId ?? null, sellerId: sellerId ?? null, categoryId: categoryId ?? null };
  }

  @Post()
  @RequirePermissions('commission_rules:write')
  @ApiOperation({ operationId: 'adminCommissionRuleCreate', summary: 'Proposer une règle ou une nouvelle version (soumise à approbation)' })
  @ApiZodBody(commissionRuleSchema)
  async create(@CurrentUser() u: AuthUser, @ZBody(commissionRuleSchema) b: RuleInput, @Req() req: Request) {
    if (b.validFrom.getTime() < Date.now() - 5 * 60_000) throw new UnprocessableEntityException({ code: 'RETROACTIVE_RULE', message: 'Une règle ne peut pas prendre effet dans le passé (les commandes passées gardent leur commission figée)' });
    const t = await this.target(b);
    let version = 1;
    let supersedesRuleId: bigint | null = null;
    if (b.supersedes) {
      const prev = await this.prisma.client.commissionRule.findUnique({ where: { publicId: b.supersedes } });
      if (!prev || prev.status !== 'ACTIVE') throw new UnprocessableEntityException({ code: 'SUPERSEDES_INVALID', message: 'La règle remplacée doit être active' });
      if (!sameTarget(prev, { ...prev, ruleType: b.ruleType, ...t })) throw new UnprocessableEntityException({ code: 'SUPERSEDES_INVALID', message: 'La nouvelle version doit viser la même cible' });
      version = prev.version + 1;
      supersedesRuleId = prev.id;
    }
    const r = await this.prisma.client.commissionRule.create({
      data: { publicId: ulid(), ruleType: b.ruleType, ...t, ratePercent: b.ratePercent, validFrom: b.validFrom, validTo: b.validTo ?? null, status: 'PENDING_APPROVAL', version, supersedesRuleId, note: b.note, createdBy: u.userId },
    });
    await this.audit.log({ action: 'commission_rules.proposed', resourceType: 'commission_rule', resourceId: r.publicId, actorId: u.userId, after: b, client: clientInfo(req) });
    return this.view(r);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('commission_rules:approve')
  @ApiOperation({ operationId: 'adminCommissionRuleApprove', summary: 'Approuver (autre personne que l’auteur) ; la version précédente est bornée' })
  async approve(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const rule = await this.prisma.client.commissionRule.findUnique({ where: { publicId: id } });
    if (!rule) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Règle introuvable' });
    if (rule.status !== 'PENDING_APPROVAL') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Règle déjà traitée' });
    if (rule.createdBy === u.userId) throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'La règle doit être approuvée par une autre personne que son auteur' });
    await this.prisma.client.$transaction(async (tx) => {
      // Verrou sur les règles de la même cible : deux approbations simultanées ne peuvent pas créer de chevauchement
      await tx.$queryRaw`SELECT id FROM commission_rules WHERE rule_type = ${rule.ruleType} AND status = 'ACTIVE' FOR UPDATE`;
      const active = (await tx.commissionRule.findMany({ where: { ruleType: rule.ruleType, status: 'ACTIVE', productId: rule.productId, sellerId: rule.sellerId, categoryId: rule.categoryId } })).filter((r) => sameTarget(r, rule));
      for (const other of active) {
        if (!overlaps(other.validFrom, other.validTo, rule.validFrom, rule.validTo)) continue;
        if (other.id !== rule.supersedesRuleId) throw new ConflictException({ code: 'COMMISSION_RULE_OVERLAP', message: `Chevauchement avec la règle ${other.publicId} : créez une nouvelle version de celle-ci` });
        if (other.validFrom >= rule.validFrom) throw new ConflictException({ code: 'COMMISSION_RULE_OVERLAP', message: 'La nouvelle version doit commencer après la version qu’elle remplace' });
        await tx.commissionRule.update({ where: { id: other.id }, data: { validTo: rule.validFrom } });
      }
      await tx.commissionRule.update({ where: { id: rule.id }, data: { status: 'ACTIVE', approvedBy: u.userId, approvedAt: new Date() } });
      await this.audit.log({ action: 'commission_rules.approved', resourceType: 'commission_rule', resourceId: rule.publicId, actorId: u.userId, client: clientInfo(req) }, tx);
    });
    return this.view(await this.prisma.client.commissionRule.findUniqueOrThrow({ where: { id: rule.id } }));
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('commission_rules:approve')
  @ApiOperation({ operationId: 'adminCommissionRuleReject', summary: 'Refuser une proposition (motif obligatoire)' })
  @ApiZodBody(reasonSchema)
  async reject(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(reasonSchema) b: z.output<typeof reasonSchema>, @Req() req: Request) {
    const rule = await this.prisma.client.commissionRule.findUnique({ where: { publicId: id } });
    if (!rule) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Règle introuvable' });
    const { count } = await this.prisma.client.commissionRule.updateMany({ where: { id: rule.id, status: 'PENDING_APPROVAL' }, data: { status: 'RETIRED', note: `${rule.note ?? ''} — Refusée : ${b.reason}`.slice(0, 500) } });
    if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Règle déjà traitée' });
    await this.audit.log({ action: 'commission_rules.rejected', resourceType: 'commission_rule', resourceId: id, actorId: u.userId, after: b, client: clientInfo(req) });
    return { status: 'RETIRED' };
  }

  @Post(':id/end')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('commission_rules:approve')
  @ApiOperation({ operationId: 'adminCommissionRuleEnd', summary: 'Mettre fin à une règle active maintenant (motif obligatoire)' })
  @ApiZodBody(reasonSchema)
  async end(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(reasonSchema) b: z.output<typeof reasonSchema>, @Req() req: Request) {
    const rule = await this.prisma.client.commissionRule.findUnique({ where: { publicId: id } });
    if (!rule || rule.status !== 'ACTIVE') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Seule une règle active peut être close' });
    const now = new Date();
    if (rule.validTo && rule.validTo <= now) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Règle déjà terminée' });
    // Une règle qui n'a pas encore commencé est retirée ; sinon elle est bornée à maintenant (historique conservé)
    await this.prisma.client.commissionRule.update({ where: { id: rule.id }, data: rule.validFrom > now ? { status: 'RETIRED' } : { validTo: now } });
    await this.audit.log({ action: 'commission_rules.ended', resourceType: 'commission_rule', resourceId: id, actorId: u.userId, after: b, client: clientInfo(req) });
    return this.view(await this.prisma.client.commissionRule.findUniqueOrThrow({ where: { id: rule.id } }));
  }

  @Get('simulate')
  @RequirePermissions('commission_rules:read')
  @ApiOperation({ operationId: 'adminCommissionSimulate', summary: 'Règle applicable à un produit à une date, avec un exemple de calcul' })
  async simulate(@ZQuery(simulateQuery) q: z.output<typeof simulateQuery>) {
    const p = await this.prisma.client.product.findUnique({ where: { publicId: q.productId }, include: { category: true, variants: { where: { deletedAt: null }, take: 1, orderBy: { id: 'asc' } } } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Produit introuvable' });
    const at = q.date ?? new Date();
    const path = p.category.path.split('/').filter(Boolean).reverse();
    const rows = await this.prisma.client.commissionRule.findMany({ where: { status: 'ACTIVE' } });
    try {
      const rule = resolveCommissionRule(rows.map((r) => ({
        id: r.publicId, ruleType: r.ruleType, productId: r.productId?.toString() ?? null, sellerId: r.sellerId?.toString() ?? null, categoryId: r.categoryId?.toString() ?? null,
        ratePercent: r.ratePercent.toString(), validFrom: r.validFrom, validTo: r.validTo, status: r.status, version: r.version,
      })), { productId: p.id.toString(), sellerId: p.sellerId.toString(), categoryPath: path, at });
      const price = p.variants[0]?.price.toFixed(0) ?? null;
      const example = price ? computeCommission(price, rule.ratePercent) : null;
      return {
        at: at.toISOString(), rule: { id: rule.id, ruleType: rule.ruleType, ratePercent: String(rule.ratePercent), version: rule.version },
        example: example ? { price, commission: example.commissionAmount.toFixed(0), sellerNet: example.sellerNetAmount.toFixed(0) } : null,
      };
    } catch (e) {
      if (e instanceof DomainError) throw new UnprocessableEntityException({ code: e.code, message: e.message });
      throw e;
    }
  }
}
