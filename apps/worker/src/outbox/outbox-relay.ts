import { Prisma, type PrismaClient } from '@yianen/database';
import type { Queue } from 'bullmq';

export interface OutboxRow {
  id: bigint;
  event_id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  payload: unknown;
}

export interface DomainEventJob {
  eventId: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: unknown;
}

export interface RelayOptions {
  batchSize: number;
  /** Au-delà, l'événement passe en FAILED et doit être traité manuellement (alerte). */
  maxAttempts: number;
}

export interface RelayResult { published: number; failed: number }

/**
 * Relais « Transactional Outbox » : publie dans BullMQ les événements enregistrés en base
 * dans la même transaction que le changement métier.
 *
 * Garanties :
 *  - verrou `FOR UPDATE SKIP LOCKED` : plusieurs workers ne prennent jamais le même événement ;
 *  - `jobId = event_id` : un événement republié (crash entre l'envoi et le commit) n'est pas dupliqué ;
 *  - en cas d'échec Redis, la transaction est annulée et l'échec est compté (passage en FAILED au-delà du seuil).
 */
export class OutboxRelay {
  constructor(private readonly prisma: PrismaClient, private readonly queue: Queue, private readonly options: RelayOptions) {}

  async runOnce(): Promise<RelayResult> {
    let claimed: OutboxRow[] = [];
    try {
      const published = await this.prisma.$transaction(async (tx) => {
        claimed = await tx.$queryRaw<OutboxRow[]>`
          SELECT id, event_id, aggregate_type, aggregate_id, event_type, payload
          FROM outbox_events
          WHERE status = 'PENDING'
          ORDER BY id
          LIMIT ${this.options.batchSize}
          FOR UPDATE SKIP LOCKED`;
        if (claimed.length === 0) return 0;

        await this.queue.addBulk(
          claimed.map((r) => ({
            name: r.event_type,
            data: {
              eventId: r.event_id, aggregateType: r.aggregate_type, aggregateId: r.aggregate_id,
              eventType: r.event_type, payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
            } satisfies DomainEventJob,
            opts: { jobId: r.event_id },
          })),
        );
        await tx.$executeRaw`
          UPDATE outbox_events
          SET status = 'PUBLISHED', published_at = NOW(3), attempts = attempts + 1, last_error = NULL
          WHERE id IN (${Prisma.join(claimed.map((r) => r.id))})`;
        return claimed.length;
      }, { timeout: 15_000 });
      return { published, failed: 0 };
    } catch (err) {
      if (claimed.length === 0) throw err;
      const ids = Prisma.join(claimed.map((r) => r.id));
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
      await this.prisma.$executeRaw`
        UPDATE outbox_events
        SET status = IF(attempts + 1 >= ${this.options.maxAttempts}, 'FAILED', status), -- avant l'incrément (MySQL évalue de gauche à droite)
            attempts = attempts + 1,
            last_error = ${message}
        WHERE id IN (${ids}) AND status = 'PENDING'`;
      return { published: 0, failed: claimed.length };
    }
  }
}
