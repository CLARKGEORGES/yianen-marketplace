import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { WORKER_ENV, type WorkerEnv } from '../env';
import { QUEUES, queuePrefix } from '../queues';
import { OutboxRelay } from './outbox-relay';

/** Boucle de relais : enchaîne immédiatement si le lot était plein, sinon attend l'intervalle. */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('OutboxRelay');
  private readonly prisma: PrismaClient;
  private readonly queue: Queue;
  private readonly relay: OutboxRelay;
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;

  constructor(@Inject(WORKER_ENV) private readonly env: WorkerEnv) {
    this.prisma = createPrismaClient(env.DATABASE_URL, { poolSize: 2 });
    this.queue = new Queue(QUEUES.domainEvents, {
      connection: { url: env.REDIS_URL },
      prefix: queuePrefix(env.APP_ENV),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 7 * 24 * 3600 }, // conserve l'identifiant 7 j : déduplication des republications
        removeOnFail: false,
      },
    });
    this.relay = new OutboxRelay(this.prisma, this.queue, { batchSize: env.OUTBOX_BATCH_SIZE, maxAttempts: 10 });
  }

  onApplicationBootstrap() {
    this.schedule(0);
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick();
    }, delay);
  }

  private async tick() {
    let next = this.env.OUTBOX_POLL_INTERVAL_MS;
    try {
      const r = await this.relay.runOnce();
      if (r.published > 0) this.logger.log(`${r.published} événement(s) publié(s)`);
      if (r.failed > 0) this.logger.warn(`${r.failed} événement(s) non publiés (nouvelle tentative)`);
      if (r.published === this.env.OUTBOX_BATCH_SIZE) next = 0;
    } catch (err) {
      this.logger.error(`Relais outbox en erreur : ${err instanceof Error ? err.message : String(err)}`);
    }
    this.schedule(next);
  }

  async onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
    await this.queue.close();
    await this.prisma.$disconnect();
  }
}
