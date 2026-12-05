import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { cancelOverdueSubOrders, expireDueOrders } from '@yianen/commerce';
import { createPrismaClient, Prisma, type PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { buildApp, CapturingOtpSender, flushRateLimits } from './helpers';
import { ensureBuckets } from './fixtures';
import { makeActors } from './actors';

const DB = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const key = () => `test-${ulid()}`;

// ---- Paramètres métier : modifiés pour les tests puis restaurés ----------------------------------------
const SETTINGS = ['logistics.volumetric_divisor', 'logistics.weight_rounding_step_kg', 'logistics.consolidation_enabled', 'cod.enabled', 'cod.allowed_zones',
  'cod.max_order_amount', 'seller.accept_deadline_hours', 'checkout.reservation_ttl_minutes'];
let saved: { key: string; value: Prisma.JsonValue }[] = [];
const setSetting = (k: string, value: unknown) => prisma.businessSetting.update({ where: { key: k }, data: { value: (value ?? Prisma.JsonNull) as Prisma.InputJsonValue } });

const A = makeActors(() => ({ app, otp, prisma }));
const { customer, staff, approvedSeller, product, addressOf, inventory, buy } = A;

let admin: { token: string; userId: bigint };
let admin2: { token: string; userId: bigint };
let sellerA: Awaited<ReturnType<typeof approvedSeller>>;
let sellerB: Awaited<ReturnType<typeof approvedSeller>>;
let parentCat: string;
let childCat: string;
let prodA: { id: string; variantId: string };
let prodB: { id: string; variantId: string };

beforeAll(async () => {
  await ensureBuckets();
  ({ app, otp } = await buildApp());
  prisma = createPrismaClient(DB);
  saved = await prisma.businessSetting.findMany({ where: { key: { in: SETTINGS } }, select: { key: true, value: true } });
  await setSetting('logistics.volumetric_divisor', 5000);
  await setSetting('logistics.weight_rounding_step_kg', '0.5');
  await setSetting('logistics.consolidation_enabled', true);
  await setSetting('cod.enabled', false);
  await setSetting('cod.allowed_zones', []);
  await setSetting('cod.max_order_amount', null);
  await setSetting('seller.accept_deadline_hours', 24);
  await setSetting('checkout.reservation_ttl_minutes', 30);
  await flushRateLimits();
  admin = await staff('SUPER_ADMIN');
  admin2 = await staff('SUPER_ADMIN');
  const suffix = ulid().slice(-6).toLowerCase();
  parentCat = (await http().post('/v1/admin/categories').set(auth(admin.token)).send({ name: `Textile ${suffix}` }).expect(201)).body.id;
  childCat = (await http().post('/v1/admin/categories').set(auth(admin.token)).send({ name: `Wax ${suffix}`, parentId: parentCat }).expect(201)).body.id;
  sellerA = await approvedSeller(admin.token);
  sellerB = await approvedSeller(admin.token);
  prodA = await product(sellerA, admin.token, childCat, '15000', 10);
  prodB = await product(sellerB, admin.token, childCat, '8000', 10);
  // Commissions : catégorie PARENTE à 12,5 % (remontée de l'arbre) ; règle PRODUIT à 5 % pour B (priorité)
  const parentId = (await prisma.category.findUniqueOrThrow({ where: { slug: (await prisma.category.findFirstOrThrow({ where: { name: `Textile ${suffix}` } })).slug } })).id;
  const productB = await prisma.product.findUniqueOrThrow({ where: { publicId: prodB.id } });
  const past = new Date(Date.now() - 60_000);
  await prisma.commissionRule.create({ data: { publicId: ulid(), ruleType: 'CATEGORY', categoryId: parentId, ratePercent: '12.5', validFrom: past, status: 'ACTIVE', createdBy: admin.userId, approvedBy: admin2.userId, approvedAt: past } });
  await prisma.commissionRule.create({ data: { publicId: ulid(), ruleType: 'PRODUCT', productId: productB.id, ratePercent: '5', validFrom: past, status: 'ACTIVE', createdBy: admin.userId, approvedBy: admin2.userId, approvedAt: past } });
}, 120_000);
afterAll(async () => {
  for (const s of saved) await setSetting(s.key, s.value);
  await app.close();
  await prisma.$disconnect();
});
beforeEach(flushRateLimits);

// ------------------------------------------------------------------------------------------------
describe('Paramétrage de la livraison', () => {
  it('grille tarifaire : proposée, approuvée par une autre personne, remplace la précédente ; jamais rétroactive', async () => {
    const card = {
      zoneCode: 'Z1', kind: 'CUSTOMER_PRICE', name: `Abidjan ${ulid().slice(-5)}`, validFrom: new Date().toISOString(),
      weightRanges: [{ minKg: '0', maxKg: '1', basePrice: '1000' }, { minKg: '1', maxKg: '5', basePrice: '2000' }, { minKg: '5', maxKg: null, basePrice: '3000', pricePerExtraKg: '400' }],
      surcharges: [{ code: 'PICKUP_SELLER', label: 'Collecte vendeur', lineType: 'PICKUP', calcType: 'FIXED', value: '500', appliesWhen: { perSeller: true } }],
    };
    await http().post('/v1/admin/delivery/rate-cards').set(auth(admin.token)).send({ ...card, weightRanges: [{ minKg: '1', maxKg: null, basePrice: '1000' }] }).expect(422);
    expect((await http().post('/v1/admin/delivery/rate-cards').set(auth(admin.token)).send({ ...card, validFrom: '2020-01-01T00:00:00Z' }).expect(422)).body.error.code).toBe('RETROACTIVE_RATE_CARD');
    const created = await http().post('/v1/admin/delivery/rate-cards').set(auth(admin.token)).send(card).expect(201);
    expect(created.body.status).toBe('PENDING_APPROVAL');
    expect((await http().post(`/v1/admin/delivery/rate-cards/${created.body.id}/approve`).set(auth(admin.token)).expect(403)).body.error.code).toBe('MAKER_CHECKER');
    await http().post(`/v1/admin/delivery/rate-cards/${created.body.id}/approve`).set(auth(admin2.token)).expect(200);
    await http().post(`/v1/admin/delivery/rate-cards/${created.body.id}/approve`).set(auth(admin2.token)).expect(409);

    const active = await prisma.deliveryRateCard.findMany({ where: { zone: { code: 'Z1' }, kind: 'CUSTOMER_PRICE', status: 'ACTIVE', OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } });
    expect(active.map((c) => c.publicId)).toEqual([created.body.id]);
    const zones = await http().get('/v1/admin/delivery/zones').set(auth(admin.token)).expect(200);
    expect(zones.body.find((z: { code: string }) => z.code === 'Z1').rateCards.map((c: { id: string }) => c.id)).toContain(created.body.id);
    await http().get('/v1/admin/delivery/zones').set(auth(sellerA.token)).expect(403);
  });
});

describe('Panier', () => {
  it('panier invité : jeton, ajout, quantités bornées au stock, fusion à la connexion', async () => {
    expect((await http().get('/v1/cart').expect(200)).body).toMatchObject({ lines: [], subtotal: '0' });
    const added = await http().post('/v1/cart/items').send({ variantId: prodA.variantId, quantity: 2 }).expect(201);
    const token = added.headers['x-cart-token'] as string;
    expect(token).toBeTruthy();
    await http().post('/v1/cart/items').set('X-Cart-Token', token).send({ variantId: prodB.variantId, quantity: 1 }).expect(201);
    expect((await http().post('/v1/cart/items').set('X-Cart-Token', token).send({ variantId: prodA.variantId, quantity: 50 }).expect(409)).body.error.code).toBe('QUANTITY_UNAVAILABLE');
    const view = await http().get('/v1/cart').set('X-Cart-Token', token).expect(200);
    expect(view.body).toMatchObject({ itemsCount: 3, subtotal: '38000', hasIssues: false });
    expect(view.body.groups).toHaveLength(2);
    expect((await http().get('/v1/cart').set('X-Cart-Token', 'jeton-invente').expect(200)).body.lines).toEqual([]);

    const c = await customer();
    await http().post('/v1/cart/items').set(auth(c.token)).send({ variantId: prodA.variantId, quantity: 1 }).expect(201);
    expect((await http().post('/v1/cart/merge').set(auth(c.token)).set('X-Cart-Token', token).expect(200)).body.merged).toBe(2);
    const merged = await http().get('/v1/cart').set(auth(c.token)).expect(200);
    expect(merged.body.lines.map((l: { variantId: string; quantity: number }) => [l.variantId, l.quantity]).sort()).toEqual([[prodA.variantId, 3], [prodB.variantId, 1]].sort());
    expect((await http().get('/v1/cart').set('X-Cart-Token', token).expect(200)).body.lines).toEqual([]); // panier invité consommé

    await http().patch(`/v1/cart/items/${prodA.variantId}`).set(auth(c.token)).send({ quantity: 1 }).expect(200);
    await http().delete(`/v1/cart/items/${prodB.variantId}`).set(auth(c.token)).expect(200);
    expect((await http().get('/v1/cart').set(auth(c.token)).expect(200)).body.subtotal).toBe('15000');
  });

  it('adresses : carnet du client, communes desservies uniquement, isolation', async () => {
    const c = await customer();
    const other = await customer();
    const id = await addressOf(c.token);
    expect((await http().get('/v1/me/addresses').set(auth(c.token)).expect(200)).body).toMatchObject([{ id, isDefault: true, zone: { code: 'Z1' } }]);
    expect((await http().get('/v1/me/addresses').set(auth(other.token)).expect(200)).body).toEqual([]);
    await http().post('/v1/me/addresses').set(auth(c.token)).send({ recipientName: 'Awa', phone: '0707112233', locationId: '999999999', street: 'x' }).expect(422);
  });
});

describe('Checkout', () => {
  it('récapitulatif recalculé, idempotence, total contrôlé, instantanés et commissions', async () => {
    const c = await customer();
    const { preview, place, addressId } = await buy(c.token, [{ variantId: prodA.variantId, quantity: 2 }, { variantId: prodB.variantId, quantity: 1 }]);
    // 2 vendeurs, 1 colis consolidé : 3 × 0,6 kg = 1,8 kg → arrondi 2 kg → tranche 1–5 kg = 2 000 ; collecte 500 × 2 vendeurs
    expect(preview).toMatchObject({ itemsSubtotal: '38000', discount: '0', total: '41000', currency: 'XOF' });
    expect(preview.delivery).toMatchObject({ zone: 'Z1', parcels: 1, sellersCount: 2, billableKg: '2', total: '3000' });
    expect(preview.delivery.lines).toEqual([{ code: 'BASE', label: 'Transport', amount: '2000' }, { code: 'PICKUP_SELLER', label: 'Collecte vendeur', amount: '1000' }]);
    expect(preview.paymentMethods.cashOnDelivery.available).toBe(false);

    const invA = await inventory(prodA.variantId);
    expect((await http().post('/v1/me/checkout').set(auth(c.token)).send({ addressId, paymentMethod: 'WAVE', expectedTotal: '41000' }).expect(400)).body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const changed = await http().post('/v1/me/checkout').set(auth(c.token)).set('Idempotency-Key', key()).send({ addressId, paymentMethod: 'WAVE', expectedTotal: '40000' }).expect(409);
    expect(changed.body.error).toMatchObject({ code: 'PRICE_CHANGED', details: { total: '41000' } });

    const k = key();
    const placed = await place(k);
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({ status: 'PENDING_PAYMENT', total: '41000', nextAction: 'PAYMENT_REQUIRED' });
    expect(placed.body.orderNumber).toMatch(/^YN-\d{4}-\d{6,}$/);
    const replay = await place(k);
    expect(replay.status).toBe(201);
    expect(replay.body.orderId).toBe(placed.body.orderId);
    expect(await prisma.order.count({ where: { user: { id: c.userId } } })).toBe(1);
    expect((await http().post('/v1/me/checkout').set(auth(c.token)).set('Idempotency-Key', k).send({ addressId, paymentMethod: 'CARD', expectedTotal: '41000' }).expect(422)).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: { include: { items: { include: { commissions: true, reservation: true } } } }, deliveryQuote: { include: { items: true } } } });
    expect(order).toMatchObject({ status: 'PENDING_PAYMENT', paymentMethod: 'ORANGE_MONEY' });
    expect(order.grandTotal.toFixed(0)).toBe('41000');
    expect(order.deliveryQuote!.customerFee.toFixed(0)).toBe('3000');
    expect(order.subOrders).toHaveLength(2);
    expect(order.subOrders.every((s) => s.status === 'AWAITING_PAYMENT')).toBe(true);
    const items = order.subOrders.flatMap((s) => s.items);
    const itemA = items.find((i) => i.unitPrice.toFixed(0) === '15000')!;
    const itemB = items.find((i) => i.unitPrice.toFixed(0) === '8000')!;
    expect(itemA.commissions[0]).toMatchObject({ ruleType: 'CATEGORY', entryType: 'INITIAL' });
    expect([itemA.commissions[0]!.baseAmount.toFixed(0), itemA.commissions[0]!.commissionAmount.toFixed(0), itemA.commissions[0]!.sellerNetAmount.toFixed(0)]).toEqual(['30000', '3750', '26250']);
    expect(itemB.commissions[0]!.ruleType).toBe('PRODUCT');
    expect(itemB.commissions[0]!.commissionAmount.toFixed(0)).toBe('400');
    expect(items.every((i) => i.reservation?.status === 'ACTIVE')).toBe(true);
    expect((await inventory(prodA.variantId)).reserved).toBe(invA.reserved + 2);
    expect((await http().get('/v1/cart').set(auth(c.token)).expect(200)).body.lines).toEqual([]);

    // Vues : le client ne voit ni commission ni coût ; le vendeur ne voit rien avant confirmation ; autre client → 404
    const mine = await http().get(`/v1/me/orders/${placed.body.orderId}`).set(auth(c.token)).expect(200);
    expect(JSON.stringify(mine.body)).not.toMatch(/commission|estimatedCost/i);
    expect(mine.body.deliveryLines).toHaveLength(2);
    await http().get(`/v1/me/orders/${placed.body.orderId}`).set(auth((await customer()).token)).expect(404);
    const sellerList = await http().get('/v1/seller/orders').set(auth(sellerA.token)).expect(200);
    expect(sellerList.body.data.map((s: { id: string }) => s.id)).not.toContain(order.subOrders[0]!.publicId);
    await http().get('/v1/admin/orders').set(auth(c.token)).expect(403);

    // Annulation avant paiement : stock libéré
    await http().post(`/v1/me/orders/${placed.body.orderId}/cancel`).set(auth(c.token)).send({ reason: 'non' }).expect(422);
    await http().post(`/v1/me/orders/${placed.body.orderId}/cancel`).set(auth(c.token)).send({ reason: 'Je me suis trompée de taille' }).expect(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('CANCELLED');
    expect((await inventory(prodA.variantId)).reserved).toBe(invA.reserved);
    expect(await prisma.stockReservation.count({ where: { orderItemId: { in: items.map((i) => i.id) }, status: 'RELEASED' } })).toBe(2);
    await http().post(`/v1/me/orders/${placed.body.orderId}/cancel`).set(auth(c.token)).send({ reason: 'Encore une fois' }).expect(409);
  });

  it('panier modifié entre-temps (prix) : la commande est bloquée tant que le client n’a pas revu son panier', async () => {
    const c = await customer();
    const { place } = await buy(c.token, [{ variantId: prodB.variantId, quantity: 1 }]);
    await prisma.productVariant.update({ where: { publicId: prodB.variantId }, data: { price: '8500' } });
    try {
      const r = await place();
      expect(r.status).toBe(409);
      expect(r.body.error).toMatchObject({ code: 'PRICE_CHANGED', details: { total: '11000' } });
    } finally {
      await prisma.productVariant.update({ where: { publicId: prodB.variantId }, data: { price: '8000' } });
    }
  });

  it('survente impossible : commandes simultanées sur un stock limité', async () => {
    const prodC = await product(sellerA, admin.token, childCat, '5000', 2);
    const buyers = await Promise.all(Array.from({ length: 6 }, () => customer()));
    const carts = [];
    for (const b of buyers) carts.push(await buy(b.token, [{ variantId: prodC.variantId, quantity: 1 }]));
    const results = await Promise.all(carts.map((cart) => cart.place()));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(2);
    for (const r of results.filter((x) => x.status !== 201)) {
      expect(r.status).toBe(409);
      expect(['OUT_OF_STOCK', 'CHECKOUT_CONFLICT']).toContain(r.body.error.code);
    }
    const inv = await inventory(prodC.variantId);
    expect([inv.onHand, inv.reserved]).toEqual([2, 2]);
    expect(await prisma.order.count({ where: { subOrders: { some: { items: { some: { variant: { publicId: prodC.variantId } } } } } } })).toBe(2);

    // Expiration : délai de paiement dépassé → EXPIRED, stock libéré (tâche du worker)
    const first = await prisma.order.findUniqueOrThrow({ where: { publicId: ok[0]!.body.orderId } });
    await prisma.order.update({ where: { id: first.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireDueOrders(prisma)).toBeGreaterThanOrEqual(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('EXPIRED');
    expect((await inventory(prodC.variantId)).reserved).toBe(1);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: first.publicId, eventType: 'order.expired' } })).toBe(1);
    expect(await expireDueOrders(prisma)).toBe(0); // idempotent
  });

  it('paiement à la livraison : paramétrage, confirmation immédiate, cycle vendeur, refus avec remise en stock', async () => {
    const c = await customer();
    const cart = await buy(c.token, [{ variantId: prodA.variantId, quantity: 1 }, { variantId: prodB.variantId, quantity: 1 }], 'ORANGE_MONEY');
    const pv = (pm = 'CASH_ON_DELIVERY') => http().post('/v1/me/checkout/preview').set(auth(c.token)).send({ addressId: cart.addressId, paymentMethod: pm });
    expect((await pv().expect(422)).body.error.code).toBe('COD_UNAVAILABLE');
    await setSetting('cod.enabled', true);
    await setSetting('cod.allowed_zones', ['Z1']);
    expect((await pv().expect(422)).body.error.message).toMatch(/non configuré/);
    await setSetting('cod.max_order_amount', '10000');
    expect((await pv().expect(422)).body.error.message).toMatch(/limité à 10000 FCFA/);
    await setSetting('cod.max_order_amount', '500000');
    const preview = await pv().expect(200);
    expect(preview.body.paymentMethods.cashOnDelivery).toEqual({ available: true, reason: null });

    const before = { a: await inventory(prodA.variantId), b: await inventory(prodB.variantId), salesA: (await prisma.product.findUniqueOrThrow({ where: { publicId: prodA.id } })).salesCount };
    const placed = await http().post('/v1/me/checkout').set(auth(c.token)).set('Idempotency-Key', key()).send({ addressId: cart.addressId, paymentMethod: 'CASH_ON_DELIVERY', expectedTotal: preview.body.total }).expect(201);
    expect(placed.body).toMatchObject({ status: 'PROCESSING', nextAction: 'NONE', expiresAt: null });
    const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: { include: { seller: true } } } });
    expect(order.paidAt).toBeNull(); // le paiement COD n'est encaissé qu'à la livraison
    expect(order.subOrders.every((s) => s.status === 'PENDING_SELLER' && s.sellerAcceptDeadline !== null)).toBe(true);
    expect((await inventory(prodA.variantId)).onHand).toBe(before.a.onHand - 1);
    expect((await inventory(prodA.variantId)).reserved).toBe(before.a.reserved);
    expect((await prisma.product.findUniqueOrThrow({ where: { publicId: prodA.id } })).salesCount).toBe(before.salesA + 1);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: order.publicId, eventType: 'order.confirmed' } })).toBe(1);

    const subA = order.subOrders.find((s) => s.seller.publicId === sellerA.sellerPublicId)!;
    const subB = order.subOrders.find((s) => s.seller.publicId === sellerB.sellerPublicId)!;
    // Isolation : B ne voit ni n'agit sur la sous-commande de A
    await http().get(`/v1/seller/orders/${subA.publicId}`).set(auth(sellerB.token)).expect(404);
    await http().post(`/v1/seller/orders/${subA.publicId}/actions`).set(auth(sellerB.token)).send({ action: 'accept' }).expect(404);
    const viewA = await http().get(`/v1/seller/orders/${subA.publicId}`).set(auth(sellerA.token)).expect(200);
    expect(viewA.body.items[0].commission).toEqual({ ratePercent: '12.5', amount: '1875', sellerNet: '13125' });
    expect(JSON.stringify(viewA.body)).not.toContain('0707112233'); // pas de téléphone client avant la Phase 10

    const act = (sub: string, token: string, action: string, reason?: string) => http().post(`/v1/seller/orders/${sub}/actions`).set(auth(token)).send({ action, reason });
    expect((await act(subA.publicId, sellerA.token, 'ready').expect(409)).body.error.code).toBe('INVALID_TRANSITION');
    expect((await act(subA.publicId, sellerA.token, 'accept').expect(200)).body.status).toBe('ACCEPTED');
    await act(subA.publicId, sellerA.token, 'preparing').expect(200);
    expect((await act(subA.publicId, sellerA.token, 'ready').expect(200)).body.status).toBe('READY_FOR_PICKUP');
    expect(await prisma.outboxEvent.count({ where: { aggregateId: subA.publicId, eventType: 'sub_order.ready_for_pickup' } })).toBe(1);

    expect((await act(subB.publicId, sellerB.token, 'reject').expect(422)).body.error.code).toBe('REASON_REQUIRED');
    await act(subB.publicId, sellerB.token, 'reject', 'Rupture chez le fournisseur').expect(200);
    expect((await inventory(prodB.variantId)).onHand).toBe(before.b.onHand);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: subB.publicId, eventType: 'sub_order.rejected' } })).toBe(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PROCESSING');

    expect((await http().post(`/v1/me/orders/${order.publicId}/cancel`).set(auth(c.token)).send({ reason: 'Je ne veux plus' }).expect(409)).body.error.code).toBe('NOT_CANCELLABLE');
    const adminView = await http().get(`/v1/admin/orders/${order.publicId}`).set(auth(admin.token)).expect(200);
    expect(adminView.body.subOrders.find((s: { id: string }) => s.id === subA.publicId).items[0].commissions[0]).toMatchObject({ amount: '1875', ruleType: 'CATEGORY' });
    expect(adminView.body.history.map((h: { to: string }) => h.to)).toEqual(['PENDING_PAYMENT', 'PROCESSING']);
    await http().post(`/v1/admin/orders/${order.publicId}/cancel`).set(auth(admin.token)).send({ reason: 'Fraude suspectée' }).expect(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('CANCELLED');
    expect((await inventory(prodA.variantId)).onHand).toBe(before.a.onHand);
  });

  it('délai d’acceptation vendeur dépassé : sous-commande annulée automatiquement, stock remis', async () => {
    await setSetting('cod.enabled', true);
    await setSetting('cod.allowed_zones', ['Z1']);
    await setSetting('cod.max_order_amount', '500000');
    const c = await customer();
    const cart = await buy(c.token, [{ variantId: prodB.variantId, quantity: 2 }], 'CASH_ON_DELIVERY');
    const before = await inventory(prodB.variantId);
    const placed = await cart.place().expect(201);
    const sub = await prisma.subOrder.findFirstOrThrow({ where: { order: { publicId: placed.body.orderId } } });
    expect((await inventory(prodB.variantId)).onHand).toBe(before.onHand - 2);
    await prisma.subOrder.update({ where: { id: sub.id }, data: { sellerAcceptDeadline: new Date(Date.now() - 1000) } });
    expect(await cancelOverdueSubOrders(prisma)).toBeGreaterThanOrEqual(1);
    expect((await prisma.subOrder.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('CANCELLED');
    expect((await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId } })).status).toBe('CANCELLED');
    expect((await inventory(prodB.variantId)).onHand).toBe(before.onHand);
  });

  it('coupon YIANEN : remise répartie, base vendeur inchangée, limites d’utilisation, quota rendu à l’annulation', async () => {
    const code = `BIENVENUE${ulid().slice(-5)}`;
    const now = Date.now();
    await http().post('/v1/admin/coupons').set(auth(sellerA.token)).send({ code, type: 'PERCENT', value: '10', startsAt: new Date(now - 1000), endsAt: new Date(now + 86_400_000) }).expect(403);
    await http().post('/v1/admin/coupons').set(auth(admin.token)).send({ code, type: 'PERCENT', value: '10', maxDiscount: '2000', usageLimit: 1, startsAt: new Date(now - 1000).toISOString(), endsAt: new Date(now + 86_400_000).toISOString() }).expect(201);
    await http().post('/v1/admin/coupons').set(auth(admin.token)).send({ code, type: 'FIXED', value: '500', startsAt: new Date(now).toISOString(), endsAt: new Date(now + 1000).toISOString() }).expect(409);

    const c = await customer();
    const cart = await buy(c.token, [{ variantId: prodA.variantId, quantity: 1 }, { variantId: prodB.variantId, quantity: 1 }], 'MTN_MOMO', code.toLowerCase());
    // 23 000 × 10 % = 2 300 → plafonné à 2 000 ; total = 23 000 − 2 000 + 3 000
    expect(cart.preview).toMatchObject({ itemsSubtotal: '23000', discount: '2000', coupon: code, total: '24000' });
    const placed = await cart.place().expect(201);
    const items = await prisma.orderItem.findMany({ where: { subOrder: { order: { publicId: placed.body.orderId } } }, include: { commissions: true }, orderBy: { unitPrice: 'desc' } });
    expect(items.map((i) => i.platformDiscount.toFixed(0))).toEqual(['1305', '695']); // prorata 15 000 / 8 000, reliquat d'arrondi à la plus grosse ligne
    expect(items.map((i) => i.commissions[0]!.baseAmount.toFixed(0))).toEqual(['15000', '8000']);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code } })).usedCount).toBe(1);

    const other = await customer();
    for (const it of [{ variantId: prodA.variantId, quantity: 1 }]) await http().post('/v1/cart/items').set(auth(other.token)).send(it).expect(201);
    const addr = await addressOf(other.token);
    expect((await http().post('/v1/me/checkout/preview').set(auth(other.token)).send({ addressId: addr, paymentMethod: 'WAVE', couponCode: code }).expect(422)).body.error.code).toBe('COUPON_EXHAUSTED');
    expect((await http().post('/v1/me/checkout/preview').set(auth(other.token)).send({ addressId: addr, paymentMethod: 'WAVE', couponCode: 'INCONNU' }).expect(422)).body.error.code).toBe('COUPON_INVALID');

    await http().post(`/v1/me/orders/${placed.body.orderId}/cancel`).set(auth(c.token)).send({ reason: 'Erreur de commande' }).expect(200);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code } })).usedCount).toBe(0);
    expect(await prisma.couponRedemption.count({ where: { coupon: { code } } })).toBe(0);
  });
});

describe('Points d’entrée du site marchand', () => {
  it('communes desservies, plan du site, récapitulatif sans moyen de paiement', async () => {
    const locs = await http().get('/v1/public/delivery-locations').expect(200);
    expect(locs.body).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Cocody', zone: 'Z1' })]));
    expect(locs.body.every((l: { id: string }) => /^\d+$/.test(l.id))).toBe(true);
    const sm = await http().get('/v1/public/sitemap').query({ type: 'products' }).expect(200);
    expect(sm.body.entries.map((e: { path: string }) => e.path)).toContain(`/p/${(await prisma.product.findUniqueOrThrow({ where: { publicId: prodA.id } })).slug}-${prodA.id}`);
    await http().get('/v1/public/sitemap').query({ type: 'users' }).expect(422);
    const c = await customer();
    const { addressId } = await buy(c.token, [{ variantId: prodB.variantId, quantity: 1 }]);
    const pv = await http().post('/v1/me/checkout/preview').set(auth(c.token)).send({ addressId }).expect(200);
    expect(pv.body.paymentMethods.cashOnDelivery).toHaveProperty('available');
    await http().post('/v1/me/checkout').set(auth(c.token)).set('Idempotency-Key', key()).send({ addressId, expectedTotal: pv.body.total }).expect(422);
  });
});
