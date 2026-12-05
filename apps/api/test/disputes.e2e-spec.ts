import type { NestExpressApplication } from '@nestjs/platform-express';
import { recordDeliveryConfirmed, recordPaymentCaptured } from '@yianen/commerce';
import { createPrismaClient, Prisma, type PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { buildApp, CapturingOtpSender, flushRateLimits } from './helpers';
import { ensureBuckets } from './fixtures';
import { makeActors } from './actors';

const DB = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
const { http, auth, customer, staff, approvedSeller, product, buy } = makeActors(() => ({ app, otp, prisma }));

const SETTINGS = ['logistics.volumetric_divisor', 'logistics.weight_rounding_step_kg', 'logistics.consolidation_enabled', 'cod.enabled', 'cod.allowed_zones', 'cod.max_order_amount',
  'seller.accept_deadline_hours', 'checkout.reservation_ttl_minutes', 'payout.delay_hours', 'disputes.open_window_days'];
let saved: { key: string; value: Prisma.JsonValue }[] = [];
const setSetting = (k: string, value: unknown) => prisma.businessSetting.update({ where: { key: k }, data: { value: (value ?? Prisma.JsonNull) as Prisma.InputJsonValue } });
let admin: { token: string; userId: bigint };
let support: { token: string; userId: bigint };
let manager: { token: string; userId: bigint };
let seller: Awaited<ReturnType<typeof approvedSeller>>;
let variantId: string;

/** Commande COD encaissée puis livrée il y a `hoursAgo` heures. */
async function deliveredOrder(token: string, hoursAgo = 1) {
  const placed = await (await buy(token, [{ variantId, quantity: 1 }], 'CASH_ON_DELIVERY')).place().expect(201);
  const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: { include: { items: true } } } });
  const sub = order.subOrders[0]!;
  await prisma.$transaction(async (tx) => {
    await recordPaymentCaptured(tx, order.id, { cashAccount: '1200-CASH-COD', amount: order.grandTotal.toFixed(0) });
    await tx.subOrder.update({ where: { id: sub.id }, data: { status: 'DELIVERED' } });
    await recordDeliveryConfirmed(tx, sub.id, new Date(Date.now() - hoursAgo * 3_600_000));
  });
  return { orderId: order.publicId, subOrderId: sub.publicId, sub };
}
const wallet = async () => {
  const w = await prisma.sellerWallet.findFirstOrThrow({ where: { seller: { publicId: seller.sellerPublicId } } });
  return { pending: w.pendingAmount.toFixed(0), blocked: w.blockedAmount.toFixed(0) };
};

beforeAll(async () => {
  await ensureBuckets();
  ({ app, otp } = await buildApp());
  prisma = createPrismaClient(DB);
  saved = await prisma.businessSetting.findMany({ where: { key: { in: SETTINGS } }, select: { key: true, value: true } });
  for (const [k, v] of Object.entries({
    'logistics.volumetric_divisor': 5000, 'logistics.weight_rounding_step_kg': '0.5', 'logistics.consolidation_enabled': true, 'cod.enabled': true, 'cod.allowed_zones': ['Z1'],
    'cod.max_order_amount': '1000000', 'seller.accept_deadline_hours': 24, 'checkout.reservation_ttl_minutes': 30, 'payout.delay_hours': 48, 'disputes.open_window_days': null,
  })) await setSetting(k, v);
  await flushRateLimits();
  [admin, support, manager] = await Promise.all([staff('SUPER_ADMIN'), staff('SUPPORT_AGENT'), staff('SUPPORT_MANAGER')]);
  const admin2 = await staff('SUPER_ADMIN');
  const card = await http().post('/v1/admin/delivery/rate-cards').set(auth(admin.token)).send({
    zoneCode: 'Z1', kind: 'CUSTOMER_PRICE', name: `Abidjan ${ulid().slice(-5)}`, validFrom: new Date().toISOString(),
    weightRanges: [{ minKg: '0', maxKg: null, basePrice: '1500', pricePerExtraKg: '0' }], surcharges: [],
  }).expect(201);
  await http().post(`/v1/admin/delivery/rate-cards/${card.body.id}/approve`).set(auth(admin2.token)).expect(200);
  const cat = (await http().post('/v1/admin/categories').set(auth(admin.token)).send({ name: `Litiges ${ulid().slice(-6).toLowerCase()}` }).expect(201)).body.id as string;
  seller = await approvedSeller(admin.token);
  variantId = (await product(seller, admin.token, cat, '10000', 20)).variantId;
  const past = new Date(Date.now() - 60_000);
  await prisma.commissionRule.create({ data: { publicId: ulid(), ruleType: 'CATEGORY', categoryId: BigInt(cat), ratePercent: '10', validFrom: past, status: 'ACTIVE', createdBy: admin.userId, approvedBy: admin2.userId, approvedAt: past } });
}, 120_000);
afterAll(async () => {
  for (const s of saved) await setSetting(s.key, s.value);
  await app.close();
  await prisma.$disconnect();
});
beforeEach(flushRateLimits);

describe('Litiges', () => {
  it('délai non paramétré (503), ouverture, retenue, échanges, tranché pour le vendeur → fonds libérés', async () => {
    const c = await customer();
    const d = await deliveredOrder(c.token);
    const body = { subOrderId: d.subOrderId, reason: 'DAMAGED', description: 'Le carton était écrasé et la lampe est cassée à la livraison.' };
    expect((await http().post(`/v1/me/orders/${d.orderId}/disputes`).set(auth(c.token)).send(body).expect(503)).body.error.code).toBe('SETTING_MISSING');
    await setSetting('disputes.open_window_days', 7);

    const other = await customer();
    await http().post(`/v1/me/orders/${d.orderId}/disputes`).set(auth(other.token)).send(body).expect(404);
    await http().post(`/v1/me/orders/${d.orderId}/disputes`).set(auth(c.token)).send({ ...body, description: 'court' }).expect(422);
    expect(await wallet()).toEqual({ pending: '9000', blocked: '0' });
    const opened = await http().post(`/v1/me/orders/${d.orderId}/disputes`).set(auth(c.token)).send(body).expect(201);
    expect((await http().post(`/v1/me/orders/${d.orderId}/disputes`).set(auth(c.token)).send(body).expect(409)).body.error.code).toBe('DISPUTE_ALREADY_OPEN');
    const holds = await prisma.payoutHold.findMany({ where: { subOrderId: d.sub.id, reasonType: 'DISPUTE', status: 'ACTIVE' } });
    expect(holds.map((h) => h.amount.toFixed(0))).toEqual(['9000']);

    const mine = await http().get(`/v1/me/disputes/${opened.body.id}`).set(auth(c.token)).expect(200);
    expect(mine.body).toMatchObject({ status: 'AWAITING_SELLER', reasonLabel: 'Article endommagé', amountInDispute: '10000', messages: [{ from: 'CUSTOMER', body: body.description }] });
    expect(mine.body.fundsHeld).toBeUndefined();
    await http().get(`/v1/me/disputes/${opened.body.id}`).set(auth(other.token)).expect(404);
    expect((await http().get('/v1/me/disputes').set(auth(c.token)).expect(200)).body).toHaveLength(1);

    const list = await http().get('/v1/seller/disputes').set(auth(seller.token)).expect(200);
    expect(list.body[0]).toMatchObject({ id: opened.body.id, status: 'AWAITING_SELLER' });
    await http().post(`/v1/seller/disputes/${opened.body.id}/messages`).set(auth(seller.token)).send({ body: 'Le colis est parti intact, photos au dépôt disponibles.' }).expect(200);
    expect((await http().get(`/v1/seller/disputes/${opened.body.id}`).set(auth(seller.token)).expect(200)).body).toMatchObject({ status: 'UNDER_REVIEW', fundsHeld: true });

    await http().get('/v1/admin/disputes').set(auth(c.token)).expect(403);
    expect((await http().get('/v1/admin/disputes').query({ status: 'UNDER_REVIEW' }).set(auth(support.token)).expect(200)).body.some((x: { id: string }) => x.id === opened.body.id)).toBe(true);
    await http().post(`/v1/admin/disputes/${opened.body.id}/messages`).set(auth(support.token)).send({ body: 'Merci, nous examinons les photos du dépôt.' }).expect(200);
    const custView = await http().get(`/v1/me/disputes/${opened.body.id}`).set(auth(c.token)).expect(200);
    expect(custView.body.messages.map((m: { from: string; author: string }) => [m.from, m.from === 'AGENT' ? m.author : 'x'])).toEqual([['CUSTOMER', 'x'], ['SELLER', 'x'], ['AGENT', 'Support YIANEN']]);

    await http().post(`/v1/admin/disputes/${opened.body.id}/decide`).set(auth(support.token)).send({ outcome: 'SELLER', resolution: 'Un agent ne tranche pas seul.' }).expect(403);
    await http().post(`/v1/admin/disputes/${opened.body.id}/decide`).set(auth(manager.token)).send({ outcome: 'SELLER', resolution: 'court' }).expect(422);
    const dec = await http().post(`/v1/admin/disputes/${opened.body.id}/decide`).set(auth(manager.token)).send({ outcome: 'SELLER', resolution: 'Photos du dépôt : colis intact au départ, casse non imputable au vendeur.' }).expect(200);
    expect(dec.body.status).toBe('RESOLVED_SELLER');
    await http().post(`/v1/admin/disputes/${opened.body.id}/decide`).set(auth(manager.token)).send({ outcome: 'CUSTOMER', resolution: 'Deuxième décision interdite ici.' }).expect(409);
    await http().post(`/v1/me/disputes/${opened.body.id}/messages`).set(auth(c.token)).send({ body: 'Je conteste.' }).expect(409);
    expect(await prisma.payoutHold.count({ where: { subOrderId: d.sub.id, status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { resourceId: opened.body.id, action: 'disputes.decided' } })).toBe(1);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: opened.body.id, eventType: 'dispute.decided' } })).toBe(1);
  });

  it('en faveur du client : fonds bloqués conservés (remboursement Phase 9) ; non livré ou délai dépassé refusés', async () => {
    await setSetting('disputes.open_window_days', 7);
    const c = await customer();
    const d = await deliveredOrder(c.token);
    const opened = await http().post(`/v1/me/orders/${d.orderId}/disputes`).set(auth(c.token)).send({ subOrderId: d.subOrderId, reason: 'MISSING_ITEMS', description: 'Il manque la lampe dans le colis reçu ce matin.' }).expect(201);
    await http().post(`/v1/admin/disputes/${opened.body.id}/decide`).set(auth(manager.token)).send({ outcome: 'CUSTOMER', resolution: 'Le poids au dépôt confirme un colis vide.' }).expect(200);
    expect(await prisma.payoutHold.count({ where: { subOrderId: d.sub.id, reasonType: 'DISPUTE', status: 'ACTIVE' } })).toBe(1);
    expect((await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: opened.body.id, eventType: 'dispute.decided' } })).payload).toMatchObject({ refundRequired: true });

    const old = await deliveredOrder(c.token, 24 * 8);
    expect((await http().post(`/v1/me/orders/${old.orderId}/disputes`).set(auth(c.token)).send({ subOrderId: old.subOrderId, reason: 'OTHER', description: 'Problème constaté longtemps après la livraison.' }).expect(422)).body.error.code).toBe('DISPUTE_WINDOW_CLOSED');
    const placed = await (await buy(c.token, [{ variantId, quantity: 1 }], 'CASH_ON_DELIVERY')).place().expect(201);
    const sub = await prisma.subOrder.findFirstOrThrow({ where: { order: { publicId: placed.body.orderId } } });
    expect((await http().post(`/v1/me/orders/${placed.body.orderId}/disputes`).set(auth(c.token)).send({ subOrderId: sub.publicId, reason: 'OTHER', description: 'Commande non reçue mais litige tenté.' }).expect(422)).body.error.code).toBe('NOT_DELIVERED');
  });
});

describe('Tableaux de bord', () => {
  it('vendeur : agrégats réels de sa boutique ; back-office : blocs selon les permissions', async () => {
    const d = await http().get('/v1/seller/dashboard').set(auth(seller.token)).expect(200);
    expect(d.body.orders.DELIVERED).toBeGreaterThanOrEqual(3);
    expect(d.body.products).toMatchObject({ PUBLISHED: 1 });
    expect(d.body.openDisputes).toBe(0);
    expect(Number(d.body.sales30d.amount)).toBe(d.body.sales30d.orders * 10000);
    expect(d.body.wallet).toMatchObject({ debt: '0' });
    const c = await customer();
    await http().get('/v1/seller/dashboard').set(auth(c.token)).expect(403);
    await http().get('/v1/admin/dashboard').set(auth(c.token)).expect(403);
    const sup = await http().get('/v1/admin/dashboard').set(auth(support.token)).expect(200);
    expect(sup.body).toHaveProperty('openDisputes');
    expect(sup.body).toHaveProperty('orders24h');
    expect(sup.body).not.toHaveProperty('payouts');
    const adm = await http().get('/v1/admin/dashboard').set(auth(admin.token)).expect(200);
    expect(adm.body).toHaveProperty('payouts');
    expect(adm.body).toHaveProperty('productsPendingReview');
  });
});
