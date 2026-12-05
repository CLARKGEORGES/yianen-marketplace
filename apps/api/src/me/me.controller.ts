import { Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { changePasswordSchema, ulidSchema, updateProfileSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { publicUserSchema, okSchema, sessionSchema } from '../auth/auth.responses';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../auth/session.service';
import { ApiZodBody, openApiSchema, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';
import { RateLimit } from '../security/rate-limit';

@ApiTags('Mon compte')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService, private readonly sessions: SessionService, private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({ operationId: 'meGet', summary: 'Mon profil, mes rôles et permissions' })
  @ApiOkResponse({ schema: openApiSchema(publicUserSchema, 'output') })
  async get(@CurrentUser() u: AuthUser) {
    return this.auth.publicUser(await this.prisma.client.user.findUniqueOrThrow({ where: { id: u.userId } }));
  }

  @Patch()
  @ApiOperation({ operationId: 'meUpdate', summary: 'Modifier mon nom' })
  @ApiZodBody(updateProfileSchema)
  @ApiOkResponse({ schema: openApiSchema(publicUserSchema, 'output') })
  async update(@CurrentUser() u: AuthUser, @ZBody(updateProfileSchema) body: z.output<typeof updateProfileSchema>, @Req() req: Request) {
    const before = await this.prisma.client.user.findUniqueOrThrow({ where: { id: u.userId } });
    const after = await this.prisma.client.user.update({ where: { id: u.userId }, data: body });
    await this.audit.log({ action: 'user.profile_updated', resourceType: 'user', resourceId: u.publicId, actorId: u.userId,
      before: { firstName: before.firstName, lastName: before.lastName }, after: body, client: clientInfo(req) });
    return this.auth.publicUser(after);
  }

  @Post('password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'meChangePassword', summary: 'Changer mon mot de passe (mes autres sessions sont fermées)' })
  @ApiZodBody(changePasswordSchema)
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  @RateLimit({ name: 'change-password', limit: 10, windowSeconds: 900, by: ['ip'] })
  async changePassword(@CurrentUser() u: AuthUser, @ZBody(changePasswordSchema) body: z.output<typeof changePasswordSchema>, @Req() req: Request) {
    await this.auth.changePassword(u.userId, u.sessionId, body.currentPassword, body.newPassword, clientInfo(req));
    return { status: 'ok' as const };
  }

  @Get('sessions')
  @ApiOperation({ operationId: 'meSessions', summary: 'Mes appareils connectés' })
  @ApiOkResponse({ schema: openApiSchema(z.array(sessionSchema), 'output') })
  async listSessions(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.client.session.findMany({ where: { userId: u.userId, revokedAt: null }, orderBy: { lastSeenAt: 'desc' } });
    return rows.map((s) => ({ publicId: s.publicId, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), current: s.id === u.sessionId }));
  }

  @Delete('sessions/:id')
  @ApiOperation({ operationId: 'meRevokeSession', summary: 'Déconnecter un de mes appareils' })
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  async revokeSession(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    // Filtre par propriétaire : impossible de révoquer la session d'un autre utilisateur
    const s = await this.prisma.client.session.findFirst({ where: { publicId: id, userId: u.userId, revokedAt: null } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Session introuvable' });
    await this.sessions.revoke(s.id, s.publicId);
    await this.audit.log({ action: 'auth.session_revoked', resourceType: 'session', resourceId: s.publicId, actorId: u.userId, client: clientInfo(req) });
    return { status: 'ok' as const };
  }
}
