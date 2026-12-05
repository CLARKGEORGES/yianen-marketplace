import { ConflictException, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { couponCreateSchema } from '@yianen/validation';
import type { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';

/** Coupons financés par YIANEN (V1). Les remises financées par les vendeurs passeront par leurs promotions. */
@ApiTags('Administration — coupons')
@ApiBearerAuth()
@Controller('admin/coupons')
export class CouponsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Post()
  @RequirePermissions('promotions:write')
  @ApiOperation({ operationId: 'adminCouponCreate', summary: 'Créer un coupon (actif aux dates indiquées)' })
  @ApiZodBody(couponCreateSchema)
  async create(@CurrentUser() u: AuthUser, @ZBody(couponCreateSchema) b: z.output<typeof couponCreateSchema>, @Req() req: Request) {
    if (await this.prisma.client.coupon.findUnique({ where: { code: b.code } })) throw new ConflictException({ code: 'COUPON_EXISTS', message: 'Code déjà utilisé' });
    const c = await this.prisma.client.coupon.create({
      data: { code: b.code, type: b.type, value: b.value, minOrderAmount: b.minOrderAmount ?? null, maxDiscount: b.maxDiscount ?? null, usageLimit: b.usageLimit ?? null,
        perUserLimit: b.perUserLimit, startsAt: b.startsAt, endsAt: b.endsAt, status: 'ACTIVE', fundedBy: 'PLATFORM', createdBy: u.userId },
    });
    await this.audit.log({ action: 'promotions.coupon_created', resourceType: 'coupon', resourceId: c.code, actorId: u.userId, after: b, client: clientInfo(req) });
    return { code: c.code, status: c.status };
  }

  @Get()
  @RequirePermissions('promotions:write')
  @ApiOperation({ operationId: 'adminCouponsList', summary: 'Coupons et utilisation' })
  async list() {
    const rows = await this.prisma.client.coupon.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((c) => ({ code: c.code, type: c.type, value: c.value.toString(), usedCount: c.usedCount, usageLimit: c.usageLimit, startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString(), status: c.status }));
  }
}
