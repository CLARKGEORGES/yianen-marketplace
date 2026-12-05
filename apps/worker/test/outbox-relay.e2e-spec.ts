import { Queue } from 'bullmq';
import { ulid } from 'ulid';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { OutboxRelay } from '../src/outbox/outbox-relay';

const DATABASE_URL = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
const AGG = `test-${ulid()}`; // isole les lignes de ce test

describe('OutboxRelay (MySQL + Redis réels)', () => {
  let prisma: PrismaClient;
  let queue: Queue;
  const prefix = `yianen-test-${ulid()}`;

  const insertEvents = async (n: number) => {
    const ids = Array.from({ length: n }, () => ulid());
    await prisma.outboxEvent.createMany({
      data: ids.map((eventId, i) => ({ eventId, aggregateType: AGG, aggregateId: String(i), eventType: 'order.created', payload: { n: i, amount: '12500.00' } })),
    });
    return ids;
  };
  const rows = () => prisma.outboxEvent.findMany({ where: { aggregateType: AGG }, orderBy: { id: 'asc' } });

  beforeAll(async () => {
    prisma = createPrismaClient(DATABASE_URL);
    queue = new Queue('domain-events', { connection: { url: REDIS_URL }, prefix });
  });
  beforeEach(async () => {
    await prisma.outboxEvent.updateMany({ where: { status: 'PENDING', NOT: { aggregateType: AGG } }, data: { status: 'FAILED' } }).catch(() => undefined);
    await prisma.outboxEvent.deleteMany({ where: { aggregateType: AGG } });
    await queue.obliterate({ force: true });
  });
  afterAll(async () => {
    await prisma.outboxEvent.deleteMany({ where: { aggregateType: AGG } });
    await queue.obliterate({ force: true });
    await queue.close();
    await prisma.$disconnect();
  });

  it('publie chaque événement une fois, avec jobId = event_id, et le marque PUBLISHED', async () => {
    const ids = await insertEvents(5);
    const relay = new OutboxRelay(prisma, queue, { batchSize: 100, maxAttempts: 3 });
    expect(await relay.runOnce()).toEqual({ published: 5, failed: 0 });
    const jobs = await queue.getJobs(['waiting']);
    expect(jobs.map((j) => j.id).sort()).toEqual([...ids].sort());
    expect(jobs.find((j) => j.id === ids[0])!.data).toMatchObject({ eventType: 'order.created', payload: { n: 0, amount: '12500.00' } });
    expect((await rows()).every((r) => r.status === 'PUBLISHED' && r.publishedAt && r.attempts === 1)).toBe(true);

    expect(await relay.runOnce()).toEqual({ published: 0, failed: 0 }); // rien à republier
    expect((await queue.getJobCounts('waiting')).waiting).toBe(5);
  });

  it('deux workers concurrents ne publient jamais deux fois le même événement', async () => {
    await insertEvents(60);
    const [p1, p2] = [createPrismaClient(DATABASE_URL), createPrismaClient(DATABASE_URL)];
    const r1 = new OutboxRelay(p1, queue, { batchSize: 10, maxAttempts: 3 });
    const r2 = new OutboxRelay(p2, queue, { batchSize: 10, maxAttempts: 3 });
    let total = 0;
    for (let i = 0; i < 6; i++) {
      const [a, b] = await Promise.all([r1.runOnce(), r2.runOnce()]);
      total += a.published + b.published;
    }
    await Promise.all([p1.$disconnect(), p2.$disconnect()]);
    expect(total).toBe(60);
    expect((await queue.getJobCounts('waiting')).waiting).toBe(60);
  });

  it('republication après crash (job déjà présent) : aucun doublon dans la file', async () => {
    const [id] = await insertEvents(1);
    await queue.add('order.created', {}, { jobId: id }); // simule un envoi réussi suivi d'un crash avant commit
    await new OutboxRelay(prisma, queue, { batchSize: 10, maxAttempts: 3 }).runOnce();
    expect((await queue.getJobCounts('waiting')).waiting).toBe(1);
  });

  it('Redis indisponible : annulation, compteur d’échecs, puis FAILED au seuil', async () => {
    await insertEvents(2);
    const deadQueue = new Queue('domain-events', { connection: { url: 'redis://127.0.0.1:1', maxRetriesPerRequest: 0, enableOfflineQueue: false, retryStrategy: () => null }, prefix });
    deadQueue.on('error', () => undefined);
    const relay = new OutboxRelay(prisma, deadQueue, { batchSize: 10, maxAttempts: 2 });
    expect(await relay.runOnce()).toEqual({ published: 0, failed: 2 });
    let r = await rows();
    expect(r.every((x) => x.status === 'PENDING' && x.attempts === 1 && x.lastError)).toBe(true);
    await relay.runOnce();
    r = await rows();
    expect(r.every((x) => x.status === 'FAILED' && x.attempts === 2)).toBe(true);
    deadQueue.disconnect().catch(() => undefined);
  });
});
