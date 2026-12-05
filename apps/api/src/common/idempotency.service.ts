import { BadRequestException, ConflictException, HttpException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@yianen/database';
import { createHash } from 'node:crypto';
import { PrismaService } from '../infra/prisma.service';

const KEY = /^[A-Za-z0-9-]{16,64}$/;

/**
 * Idempotence des opérations sensibles (en-tête Idempotency-Key) :
 *  - même clé + même contenu → la réponse enregistrée est rejouée (aucun double traitement) ;
 *  - même clé + contenu différent → 422 ;
 *  - traitement encore en cours → 409 ;
 *  - échec → la clé est libérée pour permettre une nouvelle tentative.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(key: string | undefined, userId: bigint, route: string, body: unknown, fn: () => Promise<T>): Promise<T> {
    if (!key || !KEY.test(key)) throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'En-tête Idempotency-Key obligatoire (16 à 64 caractères)' });
    const requestHash = createHash('sha256').update(JSON.stringify(body ?? null)).digest('hex');
    try {
      await this.prisma.client.idempotencyKey.create({
        data: { key, userId, route, requestHash, lockedUntil: new Date(Date.now() + 60_000), expiresAt: new Date(Date.now() + 24 * 3_600_000) },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e;
      const existing = await this.prisma.client.idempotencyKey.findUniqueOrThrow({ where: { key_userId_route: { key, userId, route } } });
      if (existing.requestHash !== requestHash) throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Cette clé a déjà servi pour une autre requête' });
      if (existing.responseBody !== null) return existing.responseBody as T;
      throw new ConflictException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Requête identique en cours de traitement' });
    }
    try {
      const result = await fn();
      await this.prisma.client.idempotencyKey.update({
        where: { key_userId_route: { key, userId, route } },
        data: { responseStatus: 201, responseBody: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue, lockedUntil: null },
      });
      return result;
    } catch (e) {
      await this.prisma.client.idempotencyKey.delete({ where: { key_userId_route: { key, userId, route } } }).catch(() => undefined);
      if (e instanceof HttpException) throw e;
      throw e;
    }
  }
}
