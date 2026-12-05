import { Injectable } from '@nestjs/common';
import { PrismaService } from '../infra/prisma.service';
import { RedisService } from '../infra/redis.service';

export interface UserAccess {
  roles: string[];
  /** Permissions sur la plateforme (personnel YIANEN, livreur, client). */
  platform: string[];
  /** Permissions limitées à une boutique : sellerId → permissions. */
  sellers: Record<string, string[]>;
}

const TTL_SECONDS = 60;
const key = (userId: bigint) => `yianen:perms:${userId}`;

/**
 * Droits effectifs d'un utilisateur, mis en cache 60 s dans Redis.
 * Tout changement de rôle appelle `invalidate` : effet immédiat.
 */
@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  async forUser(userId: bigint): Promise<UserAccess> {
    try {
      await this.redis.ensureConnected();
      const cached = await this.redis.client.get(key(userId));
      if (cached) return JSON.parse(cached) as UserAccess;
    } catch { /* cache indisponible : lecture directe */ }

    const rows = await this.prisma.client.userRole.findMany({
      where: { userId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    const access: UserAccess = { roles: [], platform: [], sellers: {} };
    for (const r of rows) {
      access.roles.push(r.sellerId ? `${r.role.code}@${r.sellerId}` : r.role.code);
      const perms = r.role.permissions.map((p) => p.permission.code);
      if (r.sellerId) {
        const k = r.sellerId.toString();
        access.sellers[k] = [...new Set([...(access.sellers[k] ?? []), ...perms])];
      } else {
        access.platform.push(...perms);
      }
    }
    access.platform = [...new Set(access.platform)];
    try { await this.redis.client.set(key(userId), JSON.stringify(access), 'EX', TTL_SECONDS); } catch { /* ignore */ }
    return access;
  }

  async invalidate(userId: bigint): Promise<void> {
    try { await this.redis.ensureConnected(); await this.redis.client.del(key(userId)); } catch { /* expire seul sous 60 s */ }
  }
}
