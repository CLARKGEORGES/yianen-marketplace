import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, Logger, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RedisService } from '../infra/redis.service';
import { sha256Hex } from './crypto';

export interface RateLimitRule {
  /** Nom logique de la règle (préfixe de clé Redis). */
  name: string;
  limit: number;
  windowSeconds: number;
  /** Éléments de la clé : IP et/ou champ du corps (identifiant visé). */
  by: ('ip' | `body:${string}`)[];
}

const RATE_LIMIT = Symbol('RATE_LIMIT');
/** Une ou plusieurs règles cumulées (ex. par IP ET par compte visé). */
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMIT, rules);

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger('RateLimit');
  constructor(private readonly redis: RedisService) {}

  /** Fenêtre fixe Redis (INCR + EXPIRE). En cas de panne Redis : laisse passer (le verrouillage de compte en base reste actif). */
  async hit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; retryAfter: number }> {
    try {
      await this.redis.ensureConnected();
      const k = `yianen:rl:${key}`;
      const [[, count], [, ttl]] = (await this.redis.client.multi().incr(k).ttl(k).exec()) as [[null, number], [null, number]];
      if (ttl < 0) await this.redis.client.expire(k, windowSeconds);
      return { allowed: count <= limit, retryAfter: ttl > 0 ? ttl : windowSeconds };
    } catch (e) {
      this.logger.warn(`Limitation indisponible (Redis) : ${e instanceof Error ? e.message : String(e)}`);
      return { allowed: true, retryAfter: 0 };
    }
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly limiter: RateLimitService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.getAllAndOverride<RateLimitRule[] | undefined>(RATE_LIMIT, [ctx.getHandler(), ctx.getClass()]);
    if (!rules?.length) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    for (const rule of rules) {
      const parts = rule.by.map((b) => {
        if (b === 'ip') return `ip=${req.ip ?? 'unknown'}`;
        const field = b.slice(5);
        const raw = (req.body as Record<string, unknown> | undefined)?.[field];
        return `${field}=${sha256Hex(String(raw ?? '').trim().toLowerCase().replace(/\s/g, ''))}`;
      });
      const { allowed, retryAfter } = await this.limiter.hit(`${rule.name}:${parts.join('|')}`, rule.limit, rule.windowSeconds);
      if (!allowed) {
        ctx.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
        throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: `Trop de tentatives. Réessayez dans ${Math.ceil(retryAfter / 60)} min.` }, HttpStatus.TOO_MANY_REQUESTS);
      }
    }
    return true;
  }
}
