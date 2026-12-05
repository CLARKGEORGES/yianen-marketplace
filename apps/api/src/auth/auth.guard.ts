import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC, OPTIONAL_AUTH, PERMISSIONS, SELLER_PERMISSION, type AuthUser } from '../access/decorators';
import { PermissionsService } from '../access/permissions.service';
import { SessionService } from './session.service';

/**
 * Garde globale : toute route exige un jeton d'accès valide d'une session active, sauf @Public().
 * Vérifie ensuite les permissions déclarées (@RequirePermissions / @RequireSellerPermission).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly sessions: SessionService, private readonly perms: PermissionsService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (!header && this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH, targets)) return true;
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentification requise' });

    const p = this.sessions.verifyAccess(token);
    const active = await this.sessions.resolveActive(p);
    if (!active) throw new UnauthorizedException({ code: 'SESSION_INVALID', message: 'Session expirée. Veuillez vous reconnecter.' });
    const { userId, sessionId } = active;
    const access = await this.perms.forUser(userId);
    req.user = { userId, publicId: p.sub, sessionId, sessionPublicId: p.sid, access };

    const required = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS, targets) ?? [];
    const missing = required.filter((perm) => !access.platform.includes(perm));
    const sellerPerm = this.reflector.getAllAndOverride<string | undefined>(SELLER_PERMISSION, targets);
    if (missing.length || (sellerPerm && !Object.values(access.sellers).some((ps) => ps.includes(sellerPerm)))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Vous n’avez pas les droits nécessaires pour cette action' });
    }
    return true;
  }
}
