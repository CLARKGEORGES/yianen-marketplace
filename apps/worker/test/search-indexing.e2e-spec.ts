import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { MeiliClient } from '@yianen/search';
import { ulid } from 'ulid';
import { loadWorkerEnv } from '../src/env';
import { WorkerModule } from '../src/worker.module';

const INDEX = 'test_products_worker';
const env = loadWorkerEnv({
  DATABASE_URL: process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  MEILISEARCH_HOST: process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700',
  MEILISEARCH_API_KEY: process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min',
  MEILISEARCH_PRODUCTS_INDEX: INDEX, APP_ENV: 'DEVELOPMENT', NODE_ENV: 'test', OUTBOX_POLL_INTERVAL_MS: '100',
});

describe('Worker : outbox → BullMQ → index Meilisearch (chaîne complète)', () => {
  let ctx: INestApplicationContext;
  let prisma: PrismaClient;
  const meili = new MeiliClient(env.MEILISEARCH_HOST, env.MEILISEARCH_API_KEY);

  beforeAll(async () => {
    prisma = createPrismaClient(env.DATABASE_URL);
    await meili.request('DELETE', `/indexes/${INDEX}`).catch(() => undefined);
    ctx = await NestFactory.createApplicationContext(WorkerModule.forRoot(env), { logger: false });
    await ctx.init();
  });
  afterAll(async () => { await ctx.close(); await prisma.$disconnect(); await meili.request('DELETE', `/indexes/${INDEX}`).catch(() => undefined); });

  const waitFor = async (fn: () => Promise<boolean>, ms = 15_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 200)); }
    return false;
  };
  const inIndex = (id: string) => meili.request('GET', `/indexes/${INDEX}/documents/${id}`).then(() => true, () => false);

  it('un produit publié est indexé, puis retiré quand il ne l’est plus', async () => {
    const p = await prisma.product.findFirst({ where: { status: 'PUBLISHED', deletedAt: null, seller: { status: 'APPROVED' }, store: { status: 'ACTIVE' } } });
    if (!p) return console.warn('Aucun produit publié en base : lancer d’abord les tests e2e de l’API');
    await prisma.outboxEvent.create({ data: { eventId: ulid(), aggregateType: 'product', aggregateId: p.publicId, eventType: 'product.published', payload: {} } });
    expect(await waitFor(() => inIndex(p.publicId))).toBe(true);

    const ghost = ulid();
    await meili.upsert([{ id: ghost } as never], INDEX, true);
    await prisma.outboxEvent.create({ data: { eventId: ulid(), aggregateType: 'product', aggregateId: ghost, eventType: 'product.archived', payload: {} } });
    expect(await waitFor(async () => !(await inIndex(ghost)))).toBe(true);
  });
});
