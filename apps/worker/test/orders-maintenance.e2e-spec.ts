import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { loadWorkerEnv } from '../src/env';
import { WorkerModule } from '../src/worker.module';

const env = loadWorkerEnv({
  DATABASE_URL: process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  MEILISEARCH_HOST: process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700',
  MEILISEARCH_API_KEY: process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min',
  MEILISEARCH_PRODUCTS_INDEX: 'test_products_worker', APP_ENV: 'DEVELOPMENT', NODE_ENV: 'test',
  OUTBOX_POLL_INTERVAL_MS: '200', ORDERS_MAINTENANCE_INTERVAL_MS: '1000',
});

describe('Worker : maintenance planifiée des commandes', () => {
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

  it('une commande non payée dont le délai est dépassé expire et libère son stock, sans intervention', async () => {
    const order = await prisma.order.findFirst({ where: { status: 'PENDING_PAYMENT' }, include: { subOrders: { include: { items: { include: { reservation: true } } } } }, orderBy: { id: 'desc' } });
    if (!order) return console.warn('Aucune commande en attente : lancer d’abord les tests e2e de l’API');
    const r = order.subOrders[0]!.items[0]!.reservation!;
    const before = await prisma.inventory.findUniqueOrThrow({ where: { id: r.inventoryId } });
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await waitFor(async () => (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status === 'EXPIRED')).toBe(true);
    expect((await prisma.inventory.findUniqueOrThrow({ where: { id: r.inventoryId } })).reserved).toBe(before.reserved - r.quantity);
    expect((await prisma.stockReservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('EXPIRED');
  });
});
