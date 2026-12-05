import type { NestExpressApplication } from '@nestjs/platform-express';
import { releaseEligibleFunds, verifyWallets } from '@yianen/commerce';
import { createPrismaClient, Prisma, type PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { buildApp, CapturingOtpSender, flushRateLimits } from './helpers';
import { ensureBuckets, png, uploadPresigned } from './fixtures';
import { makeActors } from './actors';

const DB = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
const A = makeActors(() => ({ app, otp, prisma }));
const { http, auth, customer, staff, approvedSeller, product, buy, inventory } = A;
const RECIPIENT = '+2250707112233';
const HOUR = 3_600_000;

const SETTINGS = ['logistics.volumetric_divisor', 'logistics.weight_rounding_step_kg', 'logistics.consolidation_enabled', 'logistics.max_delivery_attempts', 'logistics.delivery_otp_ttl_hours',
  'logistics.photo_proof_allowed', 'cod.enabled', 'cod.allowed_zones', 'cod.max_order_amount', 'seller.accept_deadline_hours', 'checkout.reservation_ttl_minutes', 'payout.delay_hours'];
let saved: { key: string; value: Prisma.JsonValue }[] = [];
const setSetting = (k: string, value: unknown) => prisma.businessSetting.update({ where: { key: k }, data: { value: (value ?? Prisma.JsonNull) as Prisma.InputJsonValue } });

let admin: { token: string; userId: bigint };
let admin2: { token: string; userId: bigint };
let ops: { token: string; userId: bigint };
let finance: { token: string; userId: bigint };
let courier: { token: string; userId: bigint; publicId: string };
let courier2: { token: string; userId: bigint; publicId: string };
let sellerA: Awaited<ReturnType<typeof approvedSeller>>;
let sellerB: Awaited<ReturnType<typeof approvedSeller>>;
let prodA: { id: string; variantId: string };
let prodB: { id: string; variantId: string };
let hubCode: string;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Abidjan' }).format(new Date());

async function makeCourier() {
  const c = await customer();
  const publicId = (await prisma.user.findUniqueOrThrow({ where: { id: c.userId } })).publicId;
  await http().post('/v1/admin/logistics/couriers').set(auth(ops.token)).send({ userId: publicId, type: 'FREELANCE', vehicle: 'Moto', zoneCodes: ['Z1'] }).expect(201);
  return { ...c, publicId };
}
const sellerAct = (token: string, sub: string, action: string) => http().post(`/v1/seller/orders/${sub}/actions`).set(auth(token)).send({ action }).expect(200);
const route = async (stops: { kind: 'PICKUP' | 'DELIVERY'; id: string }[], who = courier) =>
  (await http().post('/v1/admin/logistics/routes').set(auth(ops.token)).send({ date: today(), courierId: who.publicId, stops }).expect(201)).body.id as string;
const pickupOf = async (subPublicId: string) => prisma.pickupRequest.findFirstOrThrow({ where: { subOrder: { publicId: subPublicId } }, include: { items: { include: { orderItem: true } } }, orderBy: { id: 'desc' } });
const collectLines = (p: Awaited<ReturnType<typeof pickupOf>>) => ({ items: p.items.map((i) => ({ orderItemId: i.orderItem.publicId, quantity: i.qtyExpected })) });

/** Commande COD amenée jusqu'à l'envoi emballé (vendeurs → collecte → hub → contrôle → emballage). */
async function packedOrder(token: string, items: { variantId: string; quantity: number }[]) {
  const placed = await (await buy(token, items, 'CASH_ON_DELIVERY')).place().expect(201);
  const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: { include: { seller: true, items: true } } } });
  const stops: { kind: 'PICKUP'; id: string }[] = [];
  for (const s of order.subOrders) {
    const t = s.seller.publicId === sellerA.sellerPublicId ? sellerA.token : sellerB.token;
    await sellerAct(t, s.publicId, 'accept');
    await sellerAct(t, s.publicId, 'ready');
    stops.push({ kind: 'PICKUP', id: (await pickupOf(s.publicId)).publicId });
  }
  const r = await route(stops);
  await http().post(`/v1/courier/routes/${r}/start`).set(auth(courier.token)).expect(200);
  for (const s of order.subOrders) {
    const p = await pickupOf(s.publicId);
    await http().post(`/v1/courier/pickups/${p.publicId}/collect`).set(auth(courier.token)).send(collectLines(p)).expect(200);
  }
  await http().post(`/v1/courier/routes/${r}/end`).set(auth(courier.token)).expect(200);
  for (const s of order.subOrders) {
    await http().post(`/v1/admin/logistics/sub-orders/${s.publicId}/receive`).set(auth(ops.token)).expect(200);
    await http().post(`/v1/admin/logistics/sub-orders/${s.publicId}/qc`).set(auth(ops.token)).send({ items: s.items.map((i) => ({ orderItemId: i.publicId, status: 'PASSED' })) }).expect(200);
  }
  const packages = [{ weightKg: '1.5', lengthCm: 40, widthCm: 30, heightCm: 20, items: order.subOrders.flatMap((s) => s.items.map((i) => ({ orderItemId: i.publicId, quantity: i.quantity }))) }];
  const ship = await http().post(`/v1/admin/logistics/orders/${order.publicId}/pack`).set(auth(ops.token)).send({ hubCode, packages }).expect(201);
  return { order, shipment: ship.body as { id: string; trackingNumber: string; codAmount: string } };
}

beforeAll(async () => {
  await ensureBuckets();
  ({ app, otp } = await buildApp());
  prisma = createPrismaClient(DB);
  saved = await prisma.businessSetting.findMany({ where: { key: { in: SETTINGS } }, select: { key: true, value: true } });
  for (const [k, v] of Object.entries({
    'logistics.volumetric_divisor': 5000, 'logistics.weight_rounding_step_kg': '0.5', 'logistics.consolidation_enabled': true, 'logistics.max_delivery_attempts': 2,
    'logistics.delivery_otp_ttl_hours': 24, 'logistics.photo_proof_allowed': false, 'cod.enabled': true, 'cod.allowed_zones': ['Z1'], 'cod.max_order_amount': '1000000',
    'seller.accept_deadline_hours': 24, 'checkout.reservation_ttl_minutes': 30, 'payout.delay_hours': 48,
  })) await setSetting(k, v);
  await flushRateLimits();
  [admin, admin2, ops, finance] = await Promise.all([staff('SUPER_ADMIN'), staff('SUPER_ADMIN'), staff('LOGISTICS_MANAGER'), staff('FINANCE_MANAGER')]);
  const card = await http().post('/v1/admin/delivery/rate-cards').set(auth(admin.token)).send({
    zoneCode: 'Z1', kind: 'CUSTOMER_PRICE', name: `Abidjan ${ulid().slice(-5)}`, validFrom: new Date().toISOString(),
    weightRanges: [{ minKg: '0', maxKg: '5', basePrice: '1500' }, { minKg: '5', maxKg: null, basePrice: '3000', pricePerExtraKg: '400' }],
    surcharges: [{ code: 'PICKUP_SELLER', label: 'Collecte vendeur', lineType: 'PICKUP', calcType: 'FIXED', value: '500', appliesWhen: { perSeller: true } }],
  }).expect(201);
  await http().post(`/v1/admin/delivery/rate-cards/${card.body.id}/approve`).set(auth(admin2.token)).expect(200);
  const cat = (await http().post('/v1/admin/categories').set(auth(admin.token)).send({ name: `Maison ${ulid().slice(-6).toLowerCase()}` }).expect(201)).body.id as string;
  const past = new Date(Date.now() - 60_000);
  await prisma.commissionRule.create({ data: { publicId: ulid(), ruleType: 'CATEGORY', categoryId: BigInt(cat), ratePercent: '10', validFrom: past, status: 'ACTIVE', createdBy: admin.userId, approvedBy: admin2.userId, approvedAt: past } });
  sellerA = await approvedSeller(admin.token);
  sellerB = await approvedSeller(admin.token);
  prodA = await product(sellerA, admin.token, cat, '12000', 30);
  prodB = await product(sellerB, admin.token, cat, '5000', 30);
  hubCode = `HUB-${ulid().slice(-6)}`;
  const loc = (await prisma.deliveryLocation.findFirstOrThrow({ where: { name: 'Treichville' } })).id.toString();
  await http().post('/v1/admin/logistics/hubs').set(auth(ops.token)).send({ code: hubCode, name: 'Hub Abidjan Sud', locationId: loc, address: 'Zone portuaire, entrepôt 12' }).expect(201);
  courier = await makeCourier();
  courier2 = await makeCourier();
}, 180_000);
afterAll(async () => {
  for (const s of saved) await setSetting(s.key, s.value);
  await app.close();
  await prisma.$disconnect();
});
beforeEach(flushRateLimits);

describe('Logistique : de la collecte à l’encaissement COD', () => {
  it('commande multi-vendeurs : collectes, hub, contrôle, consolidation, livraison avec code, remise de caisse, rapprochement, 48 h', async () => {
    const c = await customer();
    const placed = await (await buy(c.token, [{ variantId: prodA.variantId, quantity: 1 }, { variantId: prodB.variantId, quantity: 2 }], 'CASH_ON_DELIVERY')).place().expect(201);
    const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: { include: { seller: true, items: true } } } });
    const subA = order.subOrders.find((s) => s.seller.publicId === sellerA.sellerPublicId)!;
    const subB = order.subOrders.find((s) => s.seller.publicId === sellerB.sellerPublicId)!;

    // « Prête pour collecte » ⇒ demande de collecte automatique, adresse du vendeur figée
    for (const [s, t] of [[subA, sellerA.token], [subB, sellerB.token]] as const) { await sellerAct(t, s.publicId, 'accept'); await sellerAct(t, s.publicId, 'ready'); }
    const pA = await pickupOf(subA.publicId);
    const pB = await pickupOf(subB.publicId);
    expect(pA).toMatchObject({ status: 'REQUESTED' });
    expect((pA.pickupAddressSnapshot as { location: string }).location).toBe('Yopougon');
    const sellerView = await http().get('/v1/seller/pickups').set(auth(sellerA.token)).expect(200);
    expect(sellerView.body.map((p: { id: string }) => p.id)).toContain(pA.publicId);
    expect(sellerView.body.map((p: { id: string }) => p.id)).not.toContain(pB.publicId);

    const start = new Date(Date.now() + HOUR);
    await http().post(`/v1/admin/logistics/pickups/${pA.publicId}/schedule`).set(auth(ops.token)).send({ windowStart: start, windowEnd: new Date(start.getTime() + 3 * HOUR) }).expect(200);
    const r1 = await route([{ kind: 'PICKUP', id: pA.publicId }, { kind: 'PICKUP', id: pB.publicId }]);
    expect((await http().post('/v1/admin/logistics/routes').set(auth(ops.token)).send({ date: today(), courierId: courier2.publicId, stops: [{ kind: 'PICKUP', id: pA.publicId }] }).expect(409)).body.error.code).toBe('STOP_UNAVAILABLE');

    // Livreur : ses tournées seulement ; arrêts utilisables une fois la tournée démarrée
    expect((await http().get('/v1/courier/routes').set(auth(courier.token)).expect(200)).body.map((r: { id: string }) => r.id)).toContain(r1);
    await http().get(`/v1/courier/routes/${r1}`).set(auth(courier2.token)).expect(404);
    await http().get('/v1/courier/routes').set(auth(c.token)).expect(403);
    const detail = await http().get(`/v1/courier/routes/${r1}`).set(auth(courier.token)).expect(200);
    expect(detail.body.stops[0]).toMatchObject({ kind: 'PICKUP', pickupId: pA.publicId, address: { location: 'Yopougon' } });
    expect((await http().post(`/v1/courier/pickups/${pA.publicId}/collect`).set(auth(courier.token)).send(collectLines(pA)).expect(409)).body.error.code).toBe('ROUTE_NOT_STARTED');
    await http().post(`/v1/courier/routes/${r1}/start`).set(auth(courier.token)).expect(200);
    await http().post(`/v1/courier/pickups/${pA.publicId}/collect`).set(auth(courier2.token)).send(collectLines(pA)).expect(404);
    expect((await http().post(`/v1/courier/pickups/${pB.publicId}/collect`).set(auth(courier.token)).send({ items: [{ orderItemId: pB.items[0]!.orderItem.publicId, quantity: 1 }] }).expect(422)).body.error.code).toBe('PICKUP_INCOMPLETE');
    await http().post(`/v1/courier/pickups/${pA.publicId}/collect`).set(auth(courier.token)).send(collectLines(pA)).expect(200);
    await http().post(`/v1/courier/pickups/${pB.publicId}/fail`).set(auth(courier.token)).send({ reasonCode: 'SELLER_CLOSED' }).expect(200);
    await http().post(`/v1/courier/routes/${r1}/end`).set(auth(courier.token)).expect(200);
    expect((await prisma.subOrder.findUniqueOrThrow({ where: { id: subA.id } })).status).toBe('PICKED_UP');
    expect((await prisma.subOrder.findUniqueOrThrow({ where: { id: subB.id } })).status).toBe('READY_FOR_PICKUP');

    // Hub : réception, contrôle ; consolidation : on attend le second vendeur
    await http().post(`/v1/admin/logistics/sub-orders/${subA.publicId}/receive`).set(auth(ops.token)).expect(200);
    await http().post(`/v1/admin/logistics/sub-orders/${subA.publicId}/receive`).set(auth(ops.token)).expect(409);
    await http().post(`/v1/admin/logistics/sub-orders/${subA.publicId}/qc`).set(auth(ops.token)).send({ items: [] }).expect(422);
    await http().post(`/v1/admin/logistics/sub-orders/${subA.publicId}/qc`).set(auth(ops.token)).send({ items: subA.items.map((i) => ({ orderItemId: i.publicId, status: 'PASSED' })) }).expect(200);
    const pkgA = { weightKg: '0.6', lengthCm: 30, widthCm: 25, heightCm: 4, items: subA.items.map((i) => ({ orderItemId: i.publicId, quantity: i.quantity })) };
    const pkgB = { weightKg: '1.2', lengthCm: 30, widthCm: 25, heightCm: 8, items: subB.items.map((i) => ({ orderItemId: i.publicId, quantity: i.quantity })) };
    expect((await http().post(`/v1/admin/logistics/orders/${order.publicId}/pack`).set(auth(ops.token)).send({ hubCode, packages: [pkgA] }).expect(409)).body.error.code).toBe('CONSOLIDATION_PENDING');

    const r2 = await route([{ kind: 'PICKUP', id: pB.publicId }]);
    await http().post(`/v1/courier/routes/${r2}/start`).set(auth(courier.token)).expect(200);
    await http().post(`/v1/courier/pickups/${pB.publicId}/collect`).set(auth(courier.token)).send(collectLines(pB)).expect(200);
    await http().post(`/v1/courier/routes/${r2}/end`).set(auth(courier.token)).expect(200);
    await http().post(`/v1/admin/logistics/sub-orders/${subB.publicId}/receive`).set(auth(ops.token)).expect(200);
    await http().post(`/v1/admin/logistics/sub-orders/${subB.publicId}/qc`).set(auth(ops.token)).send({ items: subB.items.map((i) => ({ orderItemId: i.publicId, status: 'PASSED' })) }).expect(200);
    expect((await http().get('/v1/admin/logistics/ready-to-pack').set(auth(ops.token)).expect(200)).body.find((o: { orderId: string }) => o.orderId === order.publicId)).toMatchObject({ waitingFor: 0 });

    // Emballage : chaque article exactement une fois ; consolidation en un envoi, montant à encaisser = total
    expect((await http().post(`/v1/admin/logistics/orders/${order.publicId}/pack`).set(auth(ops.token)).send({ hubCode, packages: [pkgA] }).expect(422)).body.error.code).toBe('PACKING_MISMATCH');
    const ship = await http().post(`/v1/admin/logistics/orders/${order.publicId}/pack`).set(auth(ops.token)).send({ hubCode, packages: [pkgA, pkgB] }).expect(201);
    expect(ship.body.packages).toEqual([`${ship.body.trackingNumber}-1`, `${ship.body.trackingNumber}-2`]);
    expect(ship.body.codAmount).toBe(order.grandTotal.toFixed(0));
    await http().post(`/v1/admin/logistics/orders/${order.publicId}/pack`).set(auth(ops.token)).send({ hubCode, packages: [pkgA, pkgB] }).expect(409);

    // Suivi public : statut et étapes, aucune donnée personnelle
    const pub = await http().get(`/v1/tracking/${ship.body.trackingNumber.toLowerCase()}`).expect(200);
    expect(pub.body).toMatchObject({ status: 'PACKED', destination: 'Cocody' });
    expect(JSON.stringify(pub.body)).not.toMatch(/0707112233|Traoré|Riviera/);
    await http().get('/v1/tracking/YN123').expect(422);

    // Livraison : le code part au démarrage de la tournée ; preuve et montant exact exigés
    const r3 = await route([{ kind: 'DELIVERY', id: ship.body.id }]);
    const stopView = await http().get(`/v1/courier/routes/${r3}`).set(auth(courier.token)).expect(200);
    expect(stopView.body.stops[0]).toMatchObject({ kind: 'DELIVERY', codAmount: order.grandTotal.toFixed(0), address: { phone: RECIPIENT, location: 'Cocody' } });
    await http().post(`/v1/courier/routes/${r3}/start`).set(auth(courier.token)).expect(200);
    const code = otp.last(RECIPIENT, 'DELIVERY_CONFIRMATION')!;
    expect(code).toMatch(/^\d{6}$/);
    expect((await prisma.subOrder.findUniqueOrThrow({ where: { id: subA.id } })).status).toBe('OUT_FOR_DELIVERY');
    const deliver = (body: Record<string, unknown>) => http().post(`/v1/courier/shipments/${ship.body.id}/deliver`).set(auth(courier.token)).send(body);
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await deliver({ method: 'OTP', otp: wrong, cashCollected: order.grandTotal.toFixed(0) }).expect(422)).body.error.code).toBe('OTP_INVALID');
    expect((await deliver({ method: 'OTP', otp: code }).expect(422)).body.error.code).toBe('COD_AMOUNT_REQUIRED');
    expect((await deliver({ method: 'OTP', otp: code, cashCollected: '1000' }).expect(422)).body.error.code).toBe('COD_AMOUNT_MISMATCH');
    expect((await deliver({ method: 'PHOTO', photoKey: `proofs/${ship.body.id}/x`, recipientName: 'Awa', cashCollected: order.grandTotal.toFixed(0) }).expect(403)).body.error.code).toBe('PHOTO_PROOF_DISABLED');
    const done = await deliver({ method: 'OTP', otp: code, cashCollected: order.grandTotal.toFixed(0), latitude: 5.35, longitude: -3.99 }).expect(200);
    expect(done.body.status).toBe('DELIVERED');
    await deliver({ method: 'OTP', otp: code, cashCollected: order.grandTotal.toFixed(0) }).expect(404);
    await http().post(`/v1/courier/routes/${r3}/end`).set(auth(courier.token)).expect(200);

    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { subOrders: true } });
    expect(after.status).toBe('COMPLETED');
    expect(after.paidAt).toBeNull();
    expect(after.subOrders.every((s) => s.status === 'DELIVERED' && s.deliveredConfirmedAt)).toBe(true);
    const proof = await prisma.deliveryProof.findFirstOrThrow({ where: { shipment: { publicId: ship.body.id } } });
    expect(proof).toMatchObject({ type: 'OTP' });
    expect(proof.latitude).toBeNull(); // pas de consentement à la géolocalisation : position non enregistrée
    const elig = await prisma.payoutEligibility.findMany({ where: { orderItem: { subOrder: { orderId: order.id } } } });
    expect(elig).toHaveLength(2);
    expect(elig.every((e) => e.status === 'WAITING' && !e.paymentReconciled)).toBe(true);
    const tracking = await http().get(`/v1/me/orders/${order.publicId}/tracking`).set(auth(c.token)).expect(200);
    expect(tracking.body.shipments[0].events.map((e: { code: string }) => e.code)).toEqual(['PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED']);

    // Fonds non rapprochés : jamais disponibles, même après 48 h
    await releaseEligibleFunds(prisma, new Date(Date.now() + 49 * HOUR));
    expect((await prisma.payoutEligibility.findFirstOrThrow({ where: { id: elig[0]!.id } })).status).toBe('WAITING');

    // Remise de caisse : il manque 500 FCFA → écart signalé ; la finance passe la perte, l'encaissement est comptabilisé
    const col = await prisma.cashCollection.findFirstOrThrow({ where: { shipment: { publicId: ship.body.id } } });
    expect(col).toMatchObject({ status: 'COLLECTED' });
    const total = Number(order.grandTotal.toFixed(0));
    const remit = await http().post('/v1/admin/logistics/cash/remit').set(auth(ops.token)).send({ courierId: courier.publicId, reference: `REM-${ulid().slice(-6)}`, collections: [{ id: col.publicId, amountRemitted: total - 500 }] }).expect(200);
    expect(remit.body).toMatchObject({ discrepancies: 1, collections: [{ status: 'DISCREPANCY', shortfall: '500' }] });
    await http().post('/v1/admin/logistics/cash/remit').set(auth(ops.token)).send({ courierId: courier.publicId, reference: 'REM-BIS', collections: [{ id: col.publicId, amountRemitted: total }] }).expect(409);
    await http().post('/v1/admin/finance/cod/reconcile').set(auth(ops.token)).send({ collectionIds: [col.publicId] }).expect(403);
    expect((await http().post('/v1/admin/finance/cod/reconcile').set(auth(finance.token)).send({ collectionIds: [col.publicId] }).expect(409)).body.error.code).toBe('INVALID_TRANSITION');
    const resolved = await http().post(`/v1/admin/finance/cod/${col.publicId}/resolve`).set(auth(finance.token)).send({ decision: 'WRITE_OFF', note: 'Manque constaté, livreur de bonne foi' }).expect(200);
    expect(resolved.body.capturedOrders).toEqual([order.publicId]);

    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { idempotencyKey: `payment_captured:order:${order.id}` }, include: { lines: { include: { account: true } } } });
    const lines = entry.lines.map((l) => [l.account.code, l.debit.toFixed(0), l.credit.toFixed(0)]);
    expect(lines).toEqual(expect.arrayContaining([['1210-CASH-HUB', String(total - 500), '0'], ['6400-COST-CASH-DISCREPANCY', '500', '0'], ['2100-SELLER-PENDING', '0', '10800'], ['2100-SELLER-PENDING', '0', '9000']]));
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paidAt).not.toBeNull();
    await releaseEligibleFunds(prisma, new Date(Date.now() + 49 * HOUR));
    expect((await prisma.payoutEligibility.findMany({ where: { id: { in: elig.map((e) => e.id) } } })).every((e) => e.status === 'ELIGIBLE')).toBe(true);
    expect((await prisma.sellerWallet.findFirstOrThrow({ where: { seller: { publicId: sellerA.sellerPublicId } } })).availableAmount.toFixed(0)).toBe('10800');
    expect((await verifyWallets(prisma)).mismatches).toEqual([]);

    // Coûts réels et marge logistique
    await http().post(`/v1/admin/logistics/shipments/${ship.body.id}/costs`).set(auth(ops.token)).send({ costType: 'COURIER_FEE', amount: 1200, supplier: 'Livreur indépendant' }).expect(201);
    const sd = await http().get(`/v1/admin/logistics/shipments/${ship.body.id}`).set(auth(ops.token)).expect(200);
    expect(sd.body.orderMargin).toEqual({ fee: order.deliveryFeeTotal.toFixed(0), costs: '1200', margin: String(Number(order.deliveryFeeTotal.toFixed(0)) - 1200) });
    expect(sd.body.cash[0]).toMatchObject({ status: 'RECONCILED', remitted: String(total - 500) });
  });

  it('échecs de livraison : nouvelle tentative, retour au-delà du maximum, marchandise rendue au vendeur et remise en stock', async () => {
    const c = await customer();
    const before = await inventory(prodA.variantId);
    const { order, shipment } = await packedOrder(c.token, [{ variantId: prodA.variantId, quantity: 2 }]);
    expect((await inventory(prodA.variantId)).onHand).toBe(before.onHand - 2);

    const r1 = await route([{ kind: 'DELIVERY', id: shipment.id }]);
    await http().post(`/v1/courier/routes/${r1}/start`).set(auth(courier.token)).expect(200);
    await http().post(`/v1/courier/shipments/${shipment.id}/fail`).set(auth(courier.token)).send({ reasonCode: 'OTHER' }).expect(422);
    expect((await http().post(`/v1/courier/shipments/${shipment.id}/fail`).set(auth(courier.token)).send({ reasonCode: 'CUSTOMER_ABSENT' }).expect(200)).body).toMatchObject({ status: 'FAILED_ATTEMPT', attempts: 1, maxAttempts: 2 });
    await http().post(`/v1/courier/routes/${r1}/end`).set(auth(courier.token)).expect(200);
    expect((await prisma.subOrder.findFirstOrThrow({ where: { orderId: order.id } })).status).toBe('DELIVERY_FAILED');

    const r2 = await route([{ kind: 'DELIVERY', id: shipment.id }]);
    await http().post(`/v1/courier/routes/${r2}/start`).set(auth(courier.token)).expect(200);
    expect((await http().post(`/v1/courier/shipments/${shipment.id}/fail`).set(auth(courier.token)).send({ reasonCode: 'CUSTOMER_UNREACHABLE' }).expect(200)).body.status).toBe('RETURNING');
    await http().post(`/v1/courier/routes/${r2}/end`).set(auth(courier.token)).expect(200);
    await http().post('/v1/admin/logistics/routes').set(auth(ops.token)).send({ date: today(), courierId: courier.publicId, stops: [{ kind: 'DELIVERY', id: shipment.id }] }).expect(409);

    await http().post(`/v1/admin/logistics/shipments/${shipment.id}/return-received`).set(auth(ops.token)).expect(200);
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { subOrders: true } });
    expect(o.status).toBe('CANCELLED');
    expect(o.subOrders[0]!.status).toBe('RETURNED_TO_SELLER');
    expect((await inventory(prodA.variantId)).onHand).toBe(before.onHand);
    expect(await prisma.cashCollection.count({ where: { shipment: { publicId: shipment.id } } })).toBe(0);
    const events = (await http().get(`/v1/tracking/${shipment.trackingNumber}`).expect(200)).body.events.map((e: { code: string }) => e.code);
    expect(events).toEqual(['PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'FAILED_ATTEMPT', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'FAILED_ATTEMPT', 'RETURNING', 'RETURNED']);
  });

  it('contrôle qualité refusé : sous-commande annulée, article défectueux non remis en stock', async () => {
    const c = await customer();
    const placed = await (await buy(c.token, [{ variantId: prodB.variantId, quantity: 1 }], 'CASH_ON_DELIVERY')).place().expect(201);
    const sub = await prisma.subOrder.findFirstOrThrow({ where: { order: { publicId: placed.body.orderId } }, include: { items: true } });
    await sellerAct(sellerB.token, sub.publicId, 'accept');
    await sellerAct(sellerB.token, sub.publicId, 'ready');
    const p = await pickupOf(sub.publicId);
    const r = await route([{ kind: 'PICKUP', id: p.publicId }]);
    await http().post(`/v1/courier/routes/${r}/start`).set(auth(courier.token)).expect(200);
    await http().post(`/v1/courier/pickups/${p.publicId}/collect`).set(auth(courier.token)).send(collectLines(p)).expect(200);
    await http().post(`/v1/courier/routes/${r}/end`).set(auth(courier.token)).expect(200);
    await http().post(`/v1/admin/logistics/sub-orders/${sub.publicId}/receive`).set(auth(ops.token)).expect(200);
    const stock = await inventory(prodB.variantId);
    await http().post(`/v1/admin/logistics/sub-orders/${sub.publicId}/qc`).set(auth(ops.token)).send({ items: [{ orderItemId: sub.items[0]!.publicId, status: 'FAILED' }] }).expect(422);
    expect((await http().post(`/v1/admin/logistics/sub-orders/${sub.publicId}/qc`).set(auth(ops.token)).send({ items: [{ orderItemId: sub.items[0]!.publicId, status: 'FAILED', note: 'Emballage d’origine déchiré' }] }).expect(200)).body.status).toBe('QC_FAILED');
    const sp = (await http().get('/v1/seller/pickups').set(auth(sellerB.token)).expect(200)).body.find((x: { id: string }) => x.id === p.publicId);
    expect(sp.items[0]).toMatchObject({ qcStatus: 'FAILED', qcNote: 'Emballage d’origine déchiré' });
    await http().post(`/v1/admin/logistics/sub-orders/${sub.publicId}/qc-failure/resolve`).set(auth(ops.token)).send({ reason: 'Article non conforme rendu au vendeur' }).expect(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId } })).status).toBe('CANCELLED');
    expect((await inventory(prodB.variantId)).onHand).toBe(stock.onHand);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: sub.publicId, eventType: 'sub_order.cancelled' } })).toBe(1);
  });

  it('preuve par photo (si autorisée) : photo privée vérifiée + nom du réceptionnaire ; position enregistrée avec consentement', async () => {
    await setSetting('logistics.photo_proof_allowed', true);
    await http().post('/v1/courier/consent').set(auth(courier.token)).send({ geolocation: true }).expect(200);
    const c = await customer();
    const { order, shipment } = await packedOrder(c.token, [{ variantId: prodB.variantId, quantity: 1 }]);
    const r = await route([{ kind: 'DELIVERY', id: shipment.id }]);
    await http().post(`/v1/courier/routes/${r}/start`).set(auth(courier.token)).expect(200);
    const up = await http().post(`/v1/courier/shipments/${shipment.id}/proof-upload`).set(auth(courier.token)).expect(201);
    expect(up.body.key).toMatch(new RegExp(`^proofs/${shipment.id}/`));
    const body = { method: 'PHOTO', recipientName: 'Kouassi Jean (voisin)', cashCollected: shipment.codAmount, latitude: 5.36, longitude: -4.01 };
    expect((await http().post(`/v1/courier/shipments/${shipment.id}/deliver`).set(auth(courier.token)).send({ ...body, photoKey: up.body.key }).expect(422)).body.error.code).toBe('PROOF_INVALID');
    await uploadPresigned(up.body.upload, png(400, 400), 'image/png');
    await http().post(`/v1/courier/shipments/${shipment.id}/deliver`).set(auth(courier.token)).send({ ...body, photoKey: `proofs/${ulid()}/x` }).expect(422);
    await http().post(`/v1/courier/shipments/${shipment.id}/deliver`).set(auth(courier.token)).send({ ...body, photoKey: up.body.key }).expect(200);
    const proof = await prisma.deliveryProof.findFirstOrThrow({ where: { shipment: { publicId: shipment.id } } });
    expect(proof).toMatchObject({ type: 'PHOTO', recipientName: 'Kouassi Jean (voisin)', photoKey: up.body.key });
    expect(proof.latitude?.toString()).toBe('5.36');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('COMPLETED');
    await http().post(`/v1/courier/routes/${r}/end`).set(auth(courier.token)).expect(200);
    await http().post('/v1/courier/consent').set(auth(courier.token)).send({ geolocation: false }).expect(200);
  });

  it('tournée annulée avant départ : arrêts libérés ; livreur suspendu : plus d’accès', async () => {
    const c = await customer();
    const { shipment } = await packedOrder(c.token, [{ variantId: prodA.variantId, quantity: 1 }]);
    const r = await route([{ kind: 'DELIVERY', id: shipment.id }], courier2);
    await http().post(`/v1/admin/logistics/routes/${r}/cancel`).set(auth(ops.token)).expect(200);
    expect((await prisma.shipment.findUniqueOrThrow({ where: { publicId: shipment.id } })).status).toBe('PACKED');
    await http().post(`/v1/courier/routes/${r}/start`).set(auth(courier2.token)).expect(409);
    await http().patch(`/v1/admin/logistics/couriers/${courier2.publicId}`).set(auth(ops.token)).send({ status: 'SUSPENDED', reason: 'Contrôle de caisse en cours' }).expect(200);
    expect((await http().get('/v1/courier/routes').set(auth(courier2.token)).expect(403)).body.error.code).toBe('COURIER_INACTIVE');
    expect((await http().post('/v1/admin/logistics/routes').set(auth(ops.token)).send({ date: today(), courierId: courier2.publicId, stops: [{ kind: 'DELIVERY', id: shipment.id }] }).expect(422)).body.error.code).toBe('COURIER_UNAVAILABLE');
  });
  it('back-office : compte retrouvé par téléphone avant d’en faire un livreur ; file du hub filtrée par étape', async () => {
    const c = await customer();
    const u = await prisma.user.findUniqueOrThrow({ where: { id: c.userId } });
    const found = await http().get('/v1/admin/logistics/couriers/candidate').query({ identifier: u.phoneE164! }).set(auth(ops.token)).expect(200);
    expect(found.body).toMatchObject({ userId: u.publicId, phoneVerified: true, status: 'ACTIVE' });
    await http().get('/v1/admin/logistics/couriers/candidate').query({ identifier: '0799999999' }).set(auth(ops.token)).expect(404);
    await http().get('/v1/admin/logistics/couriers/candidate').query({ identifier: 'x' }).set(auth(ops.token)).expect(422);
    await http().get('/v1/admin/logistics/couriers/candidate').query({ identifier: u.phoneE164! }).set(auth(finance.token)).expect(403);
    const atHub = await http().get('/v1/admin/logistics/pickups').query({ subOrderStatus: 'AT_HUB' }).set(auth(ops.token)).expect(200);
    expect(atHub.body.every((p: { subOrder: { status: string } }) => p.subOrder.status === 'AT_HUB')).toBe(true);
  });
});
