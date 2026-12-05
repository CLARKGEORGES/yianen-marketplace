import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { UserAccess } from './permissions.service';

export interface AuthUser {
  userId: bigint;
  publicId: string;
  sessionId: bigint;
  sessionPublicId: string;
  access: UserAccess;
}

export const IS_PUBLIC = Symbol('IS_PUBLIC');
export const OPTIONAL_AUTH = Symbol('OPTIONAL_AUTH');
export const PERMISSIONS = Symbol('PERMISSIONS');
export const SELLER_PERMISSION = Symbol('SELLER_PERMISSION');

/** Utilisateur identifié s'il envoie un jeton valide, anonyme sinon (panier invité). */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH, true);

/** Route accessible sans authentification. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Toutes les permissions plateforme listées sont exigées. */
export const RequirePermissions = (...perms: string[]) => SetMetadata(PERMISSIONS, perms);
/**
 * Permission exigée sur au moins une boutique ; le contrôle d'appartenance de la ressource
 * se fait ensuite avec `AccessService.assertSeller` (le sellerId vient du jeton, jamais de l'URL seule).
 */
export const RequireSellerPermission = (perm: string) => SetMetadata(SELLER_PERMISSION, perm);

export const MaybeUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | null => ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>().user ?? null);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
  if (!user) throw new Error('CurrentUser utilisé sur une route publique');
  return user;
});
