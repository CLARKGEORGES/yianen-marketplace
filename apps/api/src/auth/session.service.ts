import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ulid } from 'ulid';
import { API_ENV, type ApiEnv } from '../config/env';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { RedisService } from '../infra/redis.service';
import type { ClientInfo } from '../security/client-info';
import { randomToken, sha256Hex } from '../security/crypto';

/** Contenu du jeton d'accès : uniquement des identifiants publics (aucun identifiant interne séquentiel). */
export interface AccessPayload { sub: string; sid: string }
export interface ActiveSession { userId: bigint; sessionId: bigint }
export interface IssuedTokens { accessToken: string; expiresIn: number; refreshToken: string; refreshExpiresAt: Date; sessionPublicId: string }

const sessionKey = (sid: string) => `yianen:sess:${sid}`;
const unauthorized = (code = 'SESSION_INVALID', message = 'Session expirée. Veuillez vous reconnecter.') =>
  new UnauthorizedException({ code, message });

/**
 * Sessions et jetons.
 *  - Jeton d'accès JWT court (15 min par défaut), signé HS256.
 *  - Jeton de rafraîchissement opaque (256 bits), stocké haché, à usage unique, rotatif.
 *  - Réutilisation d'un jeton déjà consommé = vol présumé : toute la famille et la session sont révoquées.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  private refreshExpiry() {
    return new Date(Date.now() + this.env.REFRESH_TTL_DAYS * 86_400_000);
  }

  private sign(user: { id: bigint; publicId: string }, session: { id: bigint; publicId: string }) {
    const payload: AccessPayload = { sub: user.publicId, sid: session.publicId };
    return this.jwt.sign(payload, { expiresIn: this.env.JWT_ACCESS_TTL_SECONDS });
  }

  async create(user: { id: bigint; publicId: string }, client: ClientInfo): Promise<IssuedTokens> {
    const refreshToken = randomToken();
    const refreshExpiresAt = this.refreshExpiry();
    const session = await this.prisma.client.session.create({
      data: {
        publicId: ulid(), userId: user.id, ip: client.ip, userAgent: client.userAgent,
        refreshTokens: { create: { tokenHash: sha256Hex(refreshToken), familyId: ulid(), expiresAt: refreshExpiresAt } },
      },
    });
    return { accessToken: this.sign(user, session), expiresIn: this.env.JWT_ACCESS_TTL_SECONDS, refreshToken, refreshExpiresAt, sessionPublicId: session.publicId };
  }

  /** Rotation atomique (verrou de ligne) : deux requêtes simultanées avec le même jeton → une seule réussit, l'autre déclenche la révocation. */
  async rotate(presented: string, client: ClientInfo): Promise<IssuedTokens> {
    const hash = sha256Hex(presented);
    const outcome = await this.prisma.client.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: bigint; session_id: bigint; family_id: string; expires_at: Date; used_at: Date | null; revoked_at: Date | null }[]>`
        SELECT id, session_id, family_id, expires_at, used_at, revoked_at FROM refresh_tokens WHERE token_hash = ${hash} FOR UPDATE`;
      const token = rows[0];
      if (!token) return { kind: 'unknown' as const };
      const session = await tx.session.findUniqueOrThrow({ where: { id: token.session_id }, include: { user: true } });

      if (token.used_at || token.revoked_at) {
        const now = new Date();
        await tx.refreshToken.updateMany({ where: { familyId: token.family_id, revokedAt: null }, data: { revokedAt: now } });
        await tx.session.update({ where: { id: session.id }, data: { revokedAt: session.revokedAt ?? now } });
        await this.audit.log({ action: 'auth.refresh_reuse_detected', resourceType: 'session', resourceId: session.publicId, actorId: session.userId, client }, tx);
        return { kind: 'reuse' as const, sessionPublicId: session.publicId };
      }
      if (token.expires_at.getTime() <= Date.now() || session.revokedAt || session.user.status !== 'ACTIVE') return { kind: 'invalid' as const };

      const refreshToken = randomToken();
      const refreshExpiresAt = this.refreshExpiry();
      await tx.refreshToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
      await tx.refreshToken.create({ data: { sessionId: session.id, tokenHash: sha256Hex(refreshToken), familyId: token.family_id, expiresAt: refreshExpiresAt } });
      await tx.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(), ip: client.ip } });
      return { kind: 'ok' as const, refreshToken, refreshExpiresAt, user: session.user, session };
    });

    if (outcome.kind === 'reuse') {
      await this.forget(outcome.sessionPublicId);
      throw unauthorized('REFRESH_TOKEN_REUSED', 'Session révoquée par sécurité. Veuillez vous reconnecter.');
    }
    if (outcome.kind !== 'ok') throw unauthorized();
    return {
      accessToken: this.sign(outcome.user, outcome.session), expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      refreshToken: outcome.refreshToken, refreshExpiresAt: outcome.refreshExpiresAt, sessionPublicId: outcome.session.publicId,
    };
  }

  verifyAccess(token: string): AccessPayload {
    try {
      return this.jwt.verify<AccessPayload>(token);
    } catch {
      throw unauthorized('ACCESS_TOKEN_INVALID', 'Authentification requise');
    }
  }

  /** Session active correspondant au jeton (cache Redis 60 s, effacé à la révocation), sinon null. */
  async resolveActive(payload: AccessPayload): Promise<ActiveSession | null> {
    try {
      await this.redis.ensureConnected();
      const cached = await this.redis.client.get(sessionKey(payload.sid));
      if (cached) {
        const c = JSON.parse(cached) as { u: string; s: string; p: string };
        return c.p === payload.sub ? { userId: BigInt(c.u), sessionId: BigInt(c.s) } : null;
      }
    } catch { /* lecture directe */ }
    const s = await this.prisma.client.session.findUnique({
      where: { publicId: payload.sid }, select: { id: true, revokedAt: true, userId: true, user: { select: { status: true, publicId: true } } },
    });
    if (!s || s.revokedAt || s.user.status !== 'ACTIVE' || s.user.publicId !== payload.sub) return null;
    await this.redis.client.set(sessionKey(payload.sid), JSON.stringify({ u: s.userId.toString(), s: s.id.toString(), p: s.user.publicId }), 'EX', 60).catch(() => undefined);
    return { userId: s.userId, sessionId: s.id };
  }

  async revokeByRefreshToken(presented: string): Promise<string | null> {
    const t = await this.prisma.client.refreshToken.findUnique({ where: { tokenHash: sha256Hex(presented) }, include: { session: true } });
    if (!t) return null;
    await this.revoke(t.sessionId, t.session.publicId);
    return t.session.publicId;
  }

  async revoke(sessionId: bigint, sessionPublicId: string): Promise<void> {
    const now = new Date();
    await this.prisma.client.$transaction([
      this.prisma.client.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: now } }),
      this.prisma.client.refreshToken.updateMany({ where: { sessionId, revokedAt: null }, data: { revokedAt: now } }),
    ]);
    await this.forget(sessionPublicId);
  }

  /** Révoque toutes les sessions d'un utilisateur, sauf éventuellement la session courante. */
  async revokeAllForUser(userId: bigint, exceptSessionId?: bigint): Promise<number> {
    const sessions = await this.prisma.client.session.findMany({ where: { userId, revokedAt: null, ...(exceptSessionId ? { NOT: { id: exceptSessionId } } : {}) } });
    for (const s of sessions) await this.revoke(s.id, s.publicId);
    return sessions.length;
  }

  private async forget(sessionPublicId: string) {
    await this.redis.ensureConnected().then(() => this.redis.client.del(sessionKey(sessionPublicId))).catch(() => undefined);
  }
}
