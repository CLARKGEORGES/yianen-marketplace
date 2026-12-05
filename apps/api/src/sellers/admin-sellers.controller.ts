import { Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { documentReviewSchema, sellerTransitionSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { StorageService } from '../storage/storage.service';
import { SellerService } from './seller.service';

const listQuery = z.object({
  status: z.enum(['DRAFT', 'PENDING', 'NEEDS_COMPLETION', 'APPROVED', 'SUSPENDED', 'REJECTED', 'CLOSED']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  before: z.string().regex(/^\d+$/).optional(),
});

@ApiTags('Administration — vendeurs')
@ApiBearerAuth()
@Controller('admin/sellers')
export class AdminSellersController {
  constructor(private readonly prisma: PrismaService, private readonly sellers: SellerService, private readonly storage: StorageService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('sellers:read')
  @ApiOperation({ operationId: 'adminSellersList', summary: 'Dossiers vendeurs (file d’examen : status=PENDING, plus anciens d’abord)' })
  async list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>) {
    const rows = await this.prisma.client.seller.findMany({
      where: { status: q.status, ...(q.before ? { id: { lt: BigInt(q.before) } } : {}) },
      include: { store: true, _count: { select: { documents: true } } },
      orderBy: q.status === 'PENDING' ? [{ submittedAt: 'asc' }, { id: 'asc' }] : { id: 'desc' },
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    return {
      data: page.map((s) => ({ id: s.publicId, legalName: s.legalName, type: s.type, status: s.status, storeName: s.store?.name ?? null, documents: s._count.documents, submittedAt: s.submittedAt?.toISOString() ?? null })),
      nextCursor: rows.length > q.limit && q.status !== 'PENDING' ? page[page.length - 1]!.id.toString() : null,
    };
  }

  @Get(':id')
  @RequirePermissions('sellers:read', 'seller_documents:read')
  @ApiOperation({ operationId: 'adminSellerGet', summary: 'Dossier complet (liens de consultation des pièces valables 5 min, consultation journalisée)' })
  async get(@CurrentUser() actor: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    const s = await this.prisma.client.seller.findUnique({
      where: { publicId: id },
      include: { user: true, store: { include: { pickupAddress: { include: { deliveryLocation: true } } } }, documents: true, validationHistory: { orderBy: { createdAt: 'asc' } } },
    });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Vendeur introuvable' });
    await this.audit.log({ action: 'seller.documents_viewed', resourceType: 'seller', resourceId: s.publicId, actorId: actor.userId, client: clientInfo(req) });
    return {
      id: s.publicId, status: s.status, statusReason: s.statusReason, type: s.type, legalName: s.legalName, tradeName: s.tradeName, rccm: s.rccm, taxId: s.taxId,
      owner: { id: s.user.publicId, name: `${s.user.firstName ?? ''} ${s.user.lastName ?? ''}`.trim(), email: s.user.email, phone: s.user.phoneE164 },
      store: s.store ? { id: s.store.publicId, name: s.store.name, slug: s.store.slug, status: s.store.status, pickupCommune: s.store.pickupAddress?.deliveryLocation.name ?? null } : null,
      requiredDocuments: await this.sellers.requiredDocuments(s.type),
      documents: await Promise.all(s.documents.map(async (d) => ({
        ...this.sellers.documentView(d), downloadUrl: d.scanStatus === 'CLEAN' ? await this.storage.presignDownload(d.s3Key) : null,
      }))),
      history: s.validationHistory.map((h) => ({ from: h.fromStatus, to: h.toStatus, reason: h.reason, at: h.createdAt.toISOString() })),
    };
  }

  @Post(':id/documents/:docId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sellers:approve')
  @ApiOperation({ operationId: 'adminSellerDocumentReview', summary: 'Accepter ou refuser une pièce' })
  @ApiZodBody(documentReviewSchema)
  async review(@CurrentUser() actor: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Param('docId', new ZodPipe(ulidSchema)) docId: string,
    @ZBody(documentReviewSchema) body: z.output<typeof documentReviewSchema>, @Req() req: Request) {
    await this.sellers.reviewDocument(actor.userId, id, docId, body.decision, body.note, clientInfo(req));
    return { status: 'ok' as const };
  }

  @Post(':id/transition')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sellers:read')
  @ApiOperation({ operationId: 'adminSellerTransition', summary: 'Décision : APPROVE, REQUEST_COMPLETION, REJECT (sellers:approve) ; SUSPEND, REACTIVATE, CLOSE (sellers:suspend)' })
  @ApiZodBody(sellerTransitionSchema)
  async transition(@CurrentUser() actor: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @ZBody(sellerTransitionSchema) body: z.output<typeof sellerTransitionSchema>, @Req() req: Request) {
    const status = await this.sellers.transition({ userId: actor.userId, platform: actor.access.platform }, id, body.action, body.reason, clientInfo(req));
    return { status };
  }
}
