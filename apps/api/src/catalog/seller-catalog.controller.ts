import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { productInputSchema, stockUpdateSchema, storeUpdateSchema, ulidSchema, uploadRequestSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequireSellerPermission, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { OutboxService } from '../platform/outbox.service';
import { clientInfo } from '../security/client-info';
import { RateLimit } from '../security/rate-limit';
import { SellerContext } from '../sellers/seller-context';
import { MediaService } from './media.service';
import { ProductService } from './product.service';

const listQuery = z.object({
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'UNPUBLISHED', 'REJECTED', 'ARCHIVED']).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
const idPipe = new ZodPipe(ulidSchema);

/** Espace vendeur : boutique, images, produits, stocks. Toutes les données sont filtrées par la boutique du jeton. */
@ApiTags('Vendeur — boutique et catalogue')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Seller-Id', required: false, description: 'Boutique visée si l’utilisateur en gère plusieurs' })
@Controller('seller')
export class SellerCatalogController {
  constructor(
    private readonly ctx: SellerContext, private readonly products: ProductService, private readonly media: MediaService,
    private readonly prisma: PrismaService, private readonly outbox: OutboxService, private readonly audit: AuditService,
  ) {}

  @Get('store')
  @RequireSellerPermission('seller:store:manage')
  @ApiOperation({ operationId: 'sellerStoreGet', summary: 'Ma boutique' })
  async store(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const s = await this.ctx.seller(u, 'seller:store:manage', req);
    const st = s.store!;
    return { id: st.publicId, name: st.name, slug: st.slug, description: st.description, email: st.email, phone: st.phoneE164, status: st.status,
      logoUrl: this.media.url(st.logoKey), bannerUrl: this.media.url(st.bannerKey), sellerStatus: s.status };
  }

  @Patch('store')
  @RequireSellerPermission('seller:store:manage')
  @ApiOperation({ operationId: 'sellerStoreUpdate', summary: 'Modifier ma boutique (logo, bannière, présentation, mode vacances)' })
  @ApiZodBody(storeUpdateSchema)
  async updateStore(@CurrentUser() u: AuthUser, @ZBody(storeUpdateSchema) body: z.output<typeof storeUpdateSchema>, @Req() req: Request) {
    const s = await this.ctx.seller(u, 'seller:store:manage', req);
    if (body.logoKey) await this.media.validateImage(s.publicId, body.logoKey, 'STORE_LOGO');
    if (body.bannerKey) await this.media.validateImage(s.publicId, body.bannerKey, 'STORE_BANNER');
    const { vacationMode, phone, ...rest } = body;
    await this.prisma.client.$transaction(async (tx) => {
      await tx.store.update({ where: { id: s.store!.id }, data: { ...rest, ...(phone ? { phoneE164: phone } : {}),
        ...(vacationMode !== undefined && s.store!.status !== 'CLOSED' && s.store!.status !== 'HIDDEN' ? { status: vacationMode ? 'VACATION' : 'ACTIVE' } : {}) } });
      if (vacationMode !== undefined) await tx.storeSetting.update({ where: { storeId: s.store!.id }, data: { vacationMode } });
      await this.outbox.emit(tx, 'seller', s.publicId, 'seller.store_updated');
      await this.audit.log({ action: 'seller.store_updated', resourceType: 'store', resourceId: s.store!.publicId, actorId: u.userId, after: body, client: clientInfo(req) }, tx);
    });
    return this.store(u, req);
  }

  @Post('uploads')
  @RequireSellerPermission('seller:products:manage')
  @RateLimit({ name: 'seller-upload', limit: 200, windowSeconds: 3600, by: ['ip'] })
  @ApiOperation({ operationId: 'sellerUploadRequest', summary: 'Préparer l’envoi d’une image (formulaire présigné)' })
  @ApiZodBody(uploadRequestSchema)
  async upload(@CurrentUser() u: AuthUser, @ZBody(uploadRequestSchema) body: z.output<typeof uploadRequestSchema>, @Req() req: Request) {
    const perm = body.purpose === 'PRODUCT_IMAGE' ? 'seller:products:manage' : 'seller:store:manage';
    const s = await this.ctx.seller(u, perm, req);
    return this.media.requestUpload(s.publicId, body.purpose);
  }

  @Get('products')
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerProductsList', summary: 'Mes produits' })
  async list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:products:manage', req);
    const where = { sellerId, status: q.status, ...(q.status === 'ARCHIVED' ? {} : { deletedAt: null }), ...(q.q ? { title: { contains: q.q } } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.client.product.count({ where }),
      this.prisma.client.product.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.perPage, take: q.perPage,
        include: { images: { take: 1, orderBy: { position: 'asc' } }, variants: { where: { deletedAt: null }, include: { inventory: true } } } }),
    ]);
    return {
      data: rows.map((p) => ({
        id: p.publicId, title: p.title, status: p.status, moderationReason: p.moderationReason, imageUrl: this.media.url(p.images[0]?.s3Key),
        priceMin: p.variants.length ? Math.min(...p.variants.map((v) => Number(v.price))).toString() : null,
        available: p.variants.reduce((s, v) => s + v.inventory.reduce((a, i) => a + i.onHand - i.reserved, 0), 0), updatedAt: p.updatedAt.toISOString(),
      })),
      page: q.page, perPage: q.perPage, total, totalPages: Math.ceil(total / q.perPage),
    };
  }

  @Post('products')
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerProductCreate', summary: 'Créer un produit (brouillon)' })
  @ApiZodBody(productInputSchema)
  async create(@CurrentUser() u: AuthUser, @ZBody(productInputSchema) body: z.output<typeof productInputSchema>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:products:manage', req);
    return this.products.view(await this.products.create(sellerId, body, u.userId, clientInfo(req)));
  }

  @Get('products/:id')
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerProductGet', summary: 'Détail d’un de mes produits' })
  async get(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    return this.products.view(await this.products.get(await this.ctx.sellerId(u, 'seller:products:manage', req), id));
  }

  @Put('products/:id')
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerProductUpdate', summary: 'Modifier un produit (retour en modération si titre, description, catégorie, marque ou photos changent)' })
  @ApiZodBody(productInputSchema)
  async update(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @ZBody(productInputSchema) body: z.output<typeof productInputSchema>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:products:manage', req);
    return this.products.view(await this.products.update(sellerId, id, body, u.userId, clientInfo(req)));
  }

  @Post('products/:id/:action')
  @HttpCode(HttpStatus.OK)
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerProductAction', summary: 'submit · unpublish · republish' })
  async action(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Param('action', new ZodPipe(z.enum(['submit', 'unpublish', 'republish']))) action: string, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:products:manage', req);
    const status = await this.products.transition(sellerId, id, action.toUpperCase() as 'SUBMIT' | 'UNPUBLISH' | 'REPUBLISH', u.userId, clientInfo(req));
    return { status };
  }

  @Delete('products/:id')
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerProductArchive', summary: 'Supprimer (archivage logique) un produit' })
  async archive(@CurrentUser() u: AuthUser, @Param('id', idPipe) id: string, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:products:manage', req);
    return { status: await this.products.transition(sellerId, id, 'ARCHIVE', u.userId, clientInfo(req)) };
  }

  @Put('inventory/:variantId')
  @RequireSellerPermission('seller:products:manage')
  @ApiOperation({ operationId: 'sellerStockSet', summary: 'Fixer le stock d’une variante (mouvement historisé)' })
  @ApiZodBody(stockUpdateSchema)
  async stock(@CurrentUser() u: AuthUser, @Param('variantId', idPipe) variantId: string, @ZBody(stockUpdateSchema) body: z.output<typeof stockUpdateSchema>, @Req() req: Request) {
    const sellerId = await this.ctx.sellerId(u, 'seller:products:manage', req);
    return this.products.setStock(sellerId, variantId, body.onHand, body.reason, u.userId, clientInfo(req));
  }
}
