import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from './decorators';

/** Contrôle d'accès par ressource : un vendeur n'accède qu'à ses propres données. */
@Injectable()
export class AccessService {
  hasPlatform(user: AuthUser, perm: string): boolean {
    return user.access.platform.includes(perm);
  }

  /** Boutiques sur lesquelles l'utilisateur détient la permission. */
  sellerIdsWith(user: AuthUser, perm: string): bigint[] {
    return Object.entries(user.access.sellers).filter(([, perms]) => perms.includes(perm)).map(([id]) => BigInt(id));
  }

  /**
   * Boutique sur laquelle agit l'utilisateur pour cette permission. Si l'utilisateur gère plusieurs boutiques,
   * l'en-tête X-Seller-Id (publicId) choisit laquelle — et doit faire partie de ses boutiques.
   */
  async resolveSeller(user: AuthUser, perm: string, headerPublicId: string | undefined, lookup: (publicId: string) => Promise<bigint | null>): Promise<bigint> {
    const ids = this.sellerIdsWith(user, perm);
    if (ids.length === 0) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Espace réservé aux vendeurs approuvés' });
    if (headerPublicId) {
      const id = await lookup(headerPublicId);
      if (id === null || !ids.includes(id)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Accès refusé à cette boutique' });
      return id;
    }
    if (ids.length > 1) throw new BadRequestException({ code: 'SELLER_CONTEXT_REQUIRED', message: 'Précisez la boutique (en-tête X-Seller-Id)' });
    return ids[0]!;
  }

  assertSeller(user: AuthUser, sellerId: bigint, perm: string): void {
    if (!(user.access.sellers[sellerId.toString()] ?? []).includes(perm)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Accès refusé à cette boutique' });
    }
  }
}
