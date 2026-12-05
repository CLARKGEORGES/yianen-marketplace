import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { cancelOverdueSubOrders, expireDueOrders } from '@yianen/commerce';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { Queue, Worker } from 'bullmq';
import { WORKER_ENV, type WorkerEnv } from '../env';
import { QUEUES, queuePrefix } from '../queues';

const JOB = 'orders-maintenance';

/**
 * Tâche planifiée BullMQ (une seule exécution par intervalle, quel que soit le nombre de workers) :
 *  - commandes non payées dont le délai de réservation est dépassé → EXPIRED, stock libéré ;
 *  - sous-commandes non acceptées dans le délai vendeur → annulées, stock remis.
 * Chaque commande est traitée sous verrou SKIP LOCKED : aucune double exécution possible.
 */
@Injectable()
export class OrdersMaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('OrdersMaintenance');
  private readonly prisma: PrismaClient;
  private readonly queue: Queue;
  private worker?: Worker;

  constructor(@Inject(WORKER_ENV) private readonly env: WorkerEnv) {
    this.prisma = createPrismaClient(env.DATABASE_URL, { poolSize: 3 });
    this.queue = new Queue(QUEUES.maintenance, { connection: { url: env.REDIS_URL }, prefix: queuePrefix(env.APP_ENV) });
  }

  /** Exécution directe (tests, commande d'exploitation). */
  async runOnce(now = new Date()) {
    const expired = await expireDueOrders(this.prisma, now);
    const overdue = await cancelOverdueSubOrders(this.prisma, now);
    if (expired || overdue) this.logger.log(`${expired} commande(s) expirée(s), ${overdue} sous-commande(s) annulée(s) (délai vendeur)`);
    return { expired, overdue };
  }

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(JOB, { every: this.env.ORDERS_MAINTENANCE_INTERVAL_MS }, { name: JOB, opts: { removeOnComplete: 100, removeOnFail: 500 } });
    this.worker = new Worker(QUEUES.maintenance, async (job) => (job.name === JOB ? this.runOnce() : undefined), {
      connection: { url: this.env.REDIS_URL, maxRetriesPerRequest: null }, prefix: queuePrefix(this.env.APP_ENV), concurrency: 1,
    });
    this.worker.on('failed', (_job, err) => this.logger.error(`Maintenance en erreur : ${err.message}`));
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue.close();
    await this.prisma.$disconnect();
  }
}
