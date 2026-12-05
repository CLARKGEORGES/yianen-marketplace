import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { moderationRejectSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { MediaService } from './media.service';
import { ProductService } from './product.service';

const q = z.object({ status: z.enum(['PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'UNPUBLISHED']).default('PENDING_REVIEW'), limit: z.coerce.number().int().min(1).max(100).default(25) });

@ApiTags('Administration — modération du catalogue')
@ApiBearerAuth()
@Controller('admin/products')
export class ModerationController {
  constructor(private readonly prisma: PrismaService, private readonly products: ProductService, private readonly media: MediaService) {}

  @Get()
  @RequirePermissions('products:read')
  @ApiOperation({ operationId: 'adminProductsList', summary: 'File de modération (plus anciens d’abord)' })
  async list(@Query(new ZodPipe(q)) query: z.output<typeof q>) {
    const rows = await this.prisma.client.product.findMany({
      where: { status: query.status, deletedAt: null }, orderBy: { updatedAt: 'asc' }, take: query.limit,
      include: { store: true, category: true, images: { orderBy: { position: 'asc' } }, variants: { where: { deletedAt: null } } },
    });
    return rows.map((p) => ({
      id: p.publicId, title: p.title, description: p.description, storeName: p.store.name, category: p.category.name, status: p.status,
      images: p.images.map((i) => this.media.url(i.s3Key)), prices: p.variants.map((v) => v.price.toFixed(0)), submittedAt: p.updatedAt.toISOString(),
    }));
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products:moderate')
  @ApiOperation({ operationId: 'adminProductApprove', summary: 'Publier un produit' })
  async approve(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    return { status: await this.products.transition(null, id, 'APPROVE', u.userId, clientInfo(req)) };
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products:moderate')
  @ApiOperation({ operationId: 'adminProductReject', summary: 'Refuser un produit (motif communiqué au vendeur)' })
  @ApiZodBody(moderationRejectSchema)
  async reject(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @ZBody(moderationRejectSchema) body: z.output<typeof moderationRejectSchema>, @Req() req: Request) {
    return { status: await this.products.transition(null, id, 'REJECT', u.userId, clientInfo(req), body.reason) };
  }
}
