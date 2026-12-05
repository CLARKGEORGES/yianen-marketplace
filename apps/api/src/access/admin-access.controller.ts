import { BadRequestException, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { grantRoleSchema, ulidSchema } from '@yianen/validation';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { SessionService } from '../auth/session.service';
import { okSchema } from '../auth/auth.responses';
import { ApiZodBody, ApiZodQuery, openApiSchema, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { CurrentUser, RequirePermissions, type AuthUser } from './decorators';
import { PermissionsService } from './permissions.service';

const roleSchema = z.object({ code: z.string(), label: z.string(), scope: z.string(), isSystem: z.boolean(), permissions: z.array(z.string()) });
const userRoleSchema = z.object({ roleCode: z.string(), label: z.string(), sellerPublicId: z.string().nullable(), grantedAt: z.string() });
const auditQuery = z.object({
  resourceType: z.string().max(60).optional(), resourceId: z.string().max(64).optional(), action: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50), before: z.coerce.bigint().optional(),
});
const auditRow = z.object({ id: z.string(), action: z.string(), resourceType: z.string(), resourceId: z.string().nullable(), actorId: z.string().nullable(), ip: z.string().nullable(), createdAt: z.string(), before: z.unknown(), after: z.unknown() });

/** Administration des accès : rôles, attribution, désactivation de comptes, journal d'audit. */
@ApiTags('Administration — accès')
@ApiBearerAuth()
@Controller('admin')
export class AdminAccessController {
  constructor(private readonly prisma: PrismaService, private readonly perms: PermissionsService, private readonly sessions: SessionService, private readonly audit: AuditService) {}

  @Get('roles')
  @RequirePermissions('roles:read')
  @ApiOperation({ operationId: 'adminListRoles', summary: 'Rôles et permissions' })
  @ApiOkResponse({ schema: openApiSchema(z.array(roleSchema), 'output') })
  async roles() {
    const roles = await this.prisma.client.role.findMany({ include: { permissions: { include: { permission: true } } }, orderBy: { id: 'asc' } });
    return roles.map((r) => ({ code: r.code, label: r.label, scope: r.scope, isSystem: r.isSystem, permissions: r.permissions.map((p) => p.permission.code).sort() }));
  }

  private async targetUser(publicId: string) {
    const user = await this.prisma.client.user.findUnique({ where: { publicId } });
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Utilisateur introuvable' });
    return user;
  }

  @Get('users/:id/roles')
  @RequirePermissions('users:read')
  @ApiOperation({ operationId: 'adminUserRoles', summary: 'Rôles d’un utilisateur' })
  @ApiOkResponse({ schema: openApiSchema(z.array(userRoleSchema), 'output') })
  async userRoles(@Param('id', new ZodPipe(ulidSchema)) id: string) {
    const user = await this.targetUser(id);
    const rows = await this.prisma.client.userRole.findMany({ where: { userId: user.id }, include: { role: true, seller: true } });
    return rows.map((r) => ({ roleCode: r.role.code, label: r.role.label, sellerPublicId: r.seller?.publicId ?? null, grantedAt: r.createdAt.toISOString() }));
  }

  @Post('users/:id/roles')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('roles:write')
  @ApiOperation({ operationId: 'adminGrantRole', summary: 'Attribuer un rôle (effet immédiat)' })
  @ApiZodBody(grantRoleSchema)
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  async grant(@CurrentUser() actor: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @ZBody(grantRoleSchema) body: z.output<typeof grantRoleSchema>, @Req() req: Request) {
    const user = await this.targetUser(id);
    const role = await this.prisma.client.role.findUnique({ where: { code: body.roleCode } });
    if (!role) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Rôle inconnu' });
    if (role.code === 'SUPER_ADMIN' && !actor.access.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Seul un super administrateur peut nommer un super administrateur' });
    }
    let sellerId: bigint | null = null;
    if (role.scope === 'SELLER') {
      if (!body.sellerPublicId) throw new BadRequestException({ code: 'SELLER_REQUIRED', message: 'Ce rôle doit être rattaché à une boutique' });
      const seller = await this.prisma.client.seller.findUnique({ where: { publicId: body.sellerPublicId } });
      if (!seller) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Vendeur introuvable' });
      sellerId = seller.id;
    } else if (body.sellerPublicId) {
      throw new BadRequestException({ code: 'SELLER_NOT_ALLOWED', message: 'Ce rôle ne se rattache pas à une boutique' });
    }
    const existing = await this.prisma.client.userRole.findFirst({ where: { userId: user.id, roleId: role.id, sellerId } });
    if (existing) throw new ConflictException({ code: 'ROLE_ALREADY_GRANTED', message: 'Rôle déjà attribué' });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id, sellerId, grantedBy: actor.userId } });
      await this.audit.log({ action: 'access.role_granted', resourceType: 'user', resourceId: user.publicId, actorId: actor.userId,
        after: { role: role.code, sellerPublicId: body.sellerPublicId ?? null }, client: clientInfo(req) }, tx);
    });
    await this.perms.invalidate(user.id);
    return { status: 'ok' as const };
  }

  @Delete('users/:id/roles/:roleCode')
  @RequirePermissions('roles:write')
  @ApiOperation({ operationId: 'adminRevokeRole', summary: 'Retirer un rôle (effet immédiat)' })
  @ApiZodQuery('sellerPublicId', z.string().length(26))
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  async revoke(@CurrentUser() actor: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Param('roleCode', new ZodPipe(z.string().regex(/^[A-Z_]{3,64}$/))) roleCode: string,
    @Query('sellerPublicId') sellerPublicId: string | undefined, @Req() req: Request) {
    const user = await this.targetUser(id);
    const role = await this.prisma.client.role.findUnique({ where: { code: roleCode } });
    const seller = sellerPublicId ? await this.prisma.client.seller.findUnique({ where: { publicId: sellerPublicId } }) : null;
    const link = role ? await this.prisma.client.userRole.findFirst({ where: { userId: user.id, roleId: role.id, sellerId: seller?.id ?? null } }) : null;
    if (!role || !link) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Rôle non attribué à cet utilisateur' });
    if (role.code === 'SUPER_ADMIN') {
      if (!actor.access.roles.includes('SUPER_ADMIN')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Action réservée au super administrateur' });
      if ((await this.prisma.client.userRole.count({ where: { roleId: role.id } })) <= 1) {
        throw new ConflictException({ code: 'LAST_SUPER_ADMIN', message: 'Impossible de retirer le dernier super administrateur' });
      }
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.userRole.delete({ where: { id: link.id } });
      await this.audit.log({ action: 'access.role_revoked', resourceType: 'user', resourceId: user.publicId, actorId: actor.userId,
        before: { role: role.code, sellerPublicId: sellerPublicId ?? null }, client: clientInfo(req) }, tx);
    });
    await this.perms.invalidate(user.id);
    return { status: 'ok' as const };
  }

  @Post('users/:id/disable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('users:write')
  @ApiOperation({ operationId: 'adminDisableUser', summary: 'Désactiver un compte et fermer toutes ses sessions' })
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  async disable(@CurrentUser() actor: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    const user = await this.targetUser(id);
    if (user.id === actor.userId) throw new ConflictException({ code: 'CANNOT_DISABLE_SELF', message: 'Vous ne pouvez pas désactiver votre propre compte' });
    await this.prisma.client.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
    const revoked = await this.sessions.revokeAllForUser(user.id);
    await this.perms.invalidate(user.id);
    await this.audit.log({ action: 'user.disabled', resourceType: 'user', resourceId: user.publicId, actorId: actor.userId, after: { sessionsRevoked: revoked }, client: clientInfo(req) });
    return { status: 'ok' as const };
  }

  @Get('audit-logs')
  @RequirePermissions('audit_logs:read')
  @ApiOperation({ operationId: 'adminAuditLogs', summary: 'Journal d’audit (pagination par curseur)' })
  @ApiOkResponse({ schema: openApiSchema(z.object({ data: z.array(auditRow), nextCursor: z.string().nullable() }), 'output') })
  async auditLogs(@Query(new ZodPipe(auditQuery)) q: z.output<typeof auditQuery>) {
    const rows = await this.prisma.client.auditLog.findMany({
      where: { resourceType: q.resourceType, resourceId: q.resourceId, action: q.action, ...(q.before ? { id: { lt: q.before } } : {}) },
      orderBy: { id: 'desc' }, take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    return {
      data: page.map((r) => ({ id: r.id.toString(), action: r.action, resourceType: r.resourceType, resourceId: r.resourceId, actorId: r.actorId?.toString() ?? null, ip: r.ip, createdAt: r.createdAt.toISOString(), before: r.before, after: r.after })),
      nextCursor: rows.length > q.limit ? page[page.length - 1]!.id.toString() : null,
    };
  }
}
