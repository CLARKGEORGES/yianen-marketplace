import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AccessService } from '../access/access.service';
import type { AuthUser } from '../access/decorators';
import { PrismaService } from '../infra/prisma.service';

/** Résout la boutique de l'utilisateur pour une permission vendeur (jamais depuis un paramètre d'URL). */
@Injectable()
export class SellerContext {
  constructor(private readonly access: AccessService, private readonly prisma: PrismaService) {}

  async sellerId(user: AuthUser, perm: string, req: Request): Promise<bigint> {
    return this.access.resolveSeller(user, perm, req.header('x-seller-id') ?? undefined, async (publicId) =>
      (await this.prisma.client.seller.findUnique({ where: { publicId }, select: { id: true } }))?.id ?? null);
  }

  async seller(user: AuthUser, perm: string, req: Request) {
    const id = await this.sellerId(user, perm, req);
    return this.prisma.client.seller.findUniqueOrThrow({ where: { id }, include: { store: true } });
  }
}
