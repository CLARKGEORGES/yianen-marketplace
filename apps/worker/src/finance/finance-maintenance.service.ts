import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { releaseEligibleFunds, verifyWallets } from '@yianen/commerce';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { Queue, Worker } from 'bullmq';
import { WORKER_ENV, type WorkerEnv } from '../env';
import { QUEUES, queuePrefix } from '../queues';

const ELIGIBILITY = 'payouts-eligibility';
const WALLET_CHECK = 'wallets-check';

/**
 * Tâches financières planifiées (exécution unique par intervalle, verrous SKIP LOCKED) :
 *  - règle des 48 h : fonds échus et rapprochés → disponibles (hors retenues) ;
 *  - contrôle quotidien : portefeuilles = grand livre ; tout écart est journalisé en erreur (alerte CloudWatch en Phase 15).
 */
@Injectable()
export class FinanceMaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('FinanceMaintenance');
  private readonly prisma: PrismaClient;
  private readonly queue: Queue;
  private worker?: Worker;

  constructor(@Inject(WORKER_ENV) private readonly env: WorkerEnv) {
    this.prisma = createPrismaClient(env.DATABASE_URL, { poolSize: 3 });
    this.queue = new Queue(QUEUES.finance, { connection: { url: env.REDIS_URL }, prefix: queuePrefix(env.APP_ENV) });
  }

  async releaseFunds(now = new Date()) {
    const n = await releaseEligibleFunds(this.prisma, now);
    if (n) this.logger.log(`${n} ligne(s) passée(s) en disponible`);
    return n;
  }

  async checkWallets() {
    const r = await verifyWallets(this.prisma);
    if (r.mismatches.length) this.logger.error(`ÉCART portefeuilles / grand livre : ${JSON.stringify(r.mismatches.slice(0, 20))}`);
    return r;
  }

  async onApplicationBootstrap() {
    const opts = { removeOnComplete: 100, removeOnFail: 500 };
    await this.queue.upsertJobScheduler(ELIGIBILITY, { every: this.env.PAYOUT_ELIGIBILITY_INTERVAL_MS }, { name: ELIGIBILITY, opts });
    await this.queue.upsertJobScheduler(WALLET_CHECK, { every: this.env.WALLET_CHECK_INTERVAL_MS }, { name: WALLET_CHECK, opts });
    this.worker = new Worker(QUEUES.finance, async (job) => {
      if (job.name === ELIGIBILITY) return this.releaseFunds();
      if (job.name === WALLET_CHECK) return (await this.checkWallets()).mismatches.length;
      throw new Error(`Tâche inconnue : ${job.name}`);
    }, { connection: { url: this.env.REDIS_URL, maxRetriesPerRequest: null }, prefix: queuePrefix(this.env.APP_ENV), concurrency: 1 });
    this.worker.on('failed', (job, err) => this.logger.error(`${job?.name ?? 'tâche'} en erreur : ${err.message}`));
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue.close();
    await this.prisma.$disconnect();
  }
}
