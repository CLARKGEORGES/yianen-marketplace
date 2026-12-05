import { Injectable } from '@nestjs/common';
import type { Prisma } from '@yianen/database';
import { ulid } from 'ulid';

/**
 * Événements métier enregistrés DANS la transaction du changement (pattern outbox) ;
 * le worker les publie ensuite dans BullMQ (indexation, notifications…).
 */
@Injectable()
export class OutboxService {
  async emit(tx: Prisma.TransactionClient, aggregateType: string, aggregateId: string, eventType: string, payload: Record<string, unknown> = {}) {
    await tx.outboxEvent.create({ data: { eventId: ulid(), aggregateType, aggregateId, eventType, payload: payload as Prisma.InputJsonValue } });
  }
}
