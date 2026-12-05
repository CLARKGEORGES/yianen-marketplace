import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Job, Worker } from 'bullmq';
import { WORKER_ENV, type WorkerEnv } from '../env';
import { QUEUES, queuePrefix } from '../queues';
import type { DomainEventJob } from '../outbox/outbox-relay';

export type DomainEventHandler = (event: DomainEventJob) => Promise<void>;

/**
 * Consommateur des événements métier. Les modules enregistrent leurs gestionnaires
 * (notifications, indexation Meilisearch, éligibilité des reversements…) à partir de la Phase 5.
 * Chaque gestionnaire DOIT être idempotent (clé : eventId).
 */
@Injectable()
export class DomainEventsConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('DomainEvents');
  private readonly handlers = new Map<string, DomainEventHandler[]>();
  private worker?: Worker<DomainEventJob>;

  constructor(@Inject(WORKER_ENV) private readonly env: WorkerEnv) {}

  register(eventType: string, handler: DomainEventHandler) {
    this.handlers.set(eventType, [...(this.handlers.get(eventType) ?? []), handler]);
  }

  async process(job: Job<DomainEventJob>): Promise<void> {
    const handlers = this.handlers.get(job.data.eventType) ?? [];
    if (handlers.length === 0) {
      this.logger.debug?.(`Aucun gestionnaire pour ${job.data.eventType} (${job.data.eventId})`);
      return;
    }
    for (const h of handlers) await h(job.data);
  }

  onApplicationBootstrap() {
    this.worker = new Worker<DomainEventJob>(QUEUES.domainEvents, (job) => this.process(job), {
      connection: { url: this.env.REDIS_URL },
      prefix: queuePrefix(this.env.APP_ENV),
      concurrency: 10,
    });
    this.worker.on('failed', (job, err) => this.logger.warn(`Échec ${job?.name} (${job?.id}) : ${err.message}`));
  }

  async onApplicationShutdown() {
    await this.worker?.close();
  }
}
