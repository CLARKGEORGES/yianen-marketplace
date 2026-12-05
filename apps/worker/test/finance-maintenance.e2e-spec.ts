import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { verifyWallets } from '@yianen/commerce';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { loadWorkerEnv } from '../src/env';
import { WorkerModule } from '../src/worker.module';

const env = loadWorkerEnv({
  DATABASE_URL: process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  MEILISEARCH_HOST: process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700',
  MEILISEARCH_API_KEY: process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min',
  MEILISEARCH_PRODUCTS_INDEX: 'test_products_worker', APP_ENV: 'DEVELOPMENT', NODE_ENV: 'test',
  OUTBOX_POLL_INTERVAL_MS: '200', ORDERS_MAINTENANCE_INTERVAL_MS: '60000', PAYOUT_ELIGIBILITY_INTERVAL_MS: '1000',
});

describe('Worker : tâches financières planifiées', () => {
  let ctx: INestApplicationContext;
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = createPrismaClient(env.DATABASE_URL);
    ctx = await NestFactory.createApplicationContext(WorkerModule.forRoot(env), { logger: false });
    await ctx.init();
  });
  afterAll(async () => { await ctx.close(); await prisma.$disconnect(); });

  const waitFor = async (fn: () => Promise<boolean>, ms = 15_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); }
    return false;
  };

  it('règle des 48 h : des fonds échus passent en disponible sans intervention, portefeuilles = grand livre', async () => {
    const e = await prisma.payoutEligibility.findFirst({ where: { status: 'WAITING', paymentReconciled: true }, orderBy: { id: 'desc' } });
    if (!e) return console.warn('Aucun fonds en attente : lancer d’abord les tests e2e de l’API');
    const before = await prisma.sellerWallet.findUniqueOrThrow({ where: { sellerId: e.sellerId } });
    // Échéance avancée dans le temps (équivaut à 48 h écoulées)
    await prisma.payoutEligibility.update({ where: { id: e.id }, data: { eligibleAt: e.deliveryConfirmedAt } });
    expect(await waitFor(async () => (await prisma.payoutEligibility.findUniqueOrThrow({ where: { id: e.id } })).status !== 'WAITING')).toBe(true);
    const after = await prisma.sellerWallet.findUniqueOrThrow({ where: { sellerId: e.sellerId } });
    const done = await prisma.payoutEligibility.findUniqueOrThrow({ where: { id: e.id } });
    expect(after.availableAmount.minus(before.availableAmount).toFixed(0)).toBe(done.eligibleAmount.toFixed(0));
    expect((await verifyWallets(prisma)).mismatches).toEqual([]);
  });
});
