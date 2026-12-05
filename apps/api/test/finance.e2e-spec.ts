import type { NestExpressApplication } from '@nestjs/platform-express';
import { FinanceError, recordDeliveryConfirmed, recordPaymentCaptured, releaseEligibleFunds, verifyWallets } from '@yianen/commerce';
import { createPrismaClient, Prisma, type PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { buildApp, CapturingOtpSender, flushRateLimits } from './helpers';
import { ensureBuckets } from './fixtures';
import { makeActors } from './actors';

const DB = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
const A = makeActors(() => ({ app, otp, prisma }));
const { http, auth, key, customer, staff, approvedSeller, product, buy } = A;

const SETTINGS = ['logistics.volumetric_divisor', 'logistics.weight_rounding_step_kg', 'logistics.consolidation_enabled', 'cod.enabled', 'cod.allowed_zones', 'cod.max_order_amount',
  'seller.accept_deadline_hours', 'checkout.reservation_ttl_minutes', 'payout.delay_hours', 'payout.min_amount', 'payout.method_change_cooldown_hours', 'payout.mode', 'payout.freeze_on_suspension'];
let saved: { key: string; value: Prisma.JsonValue }[] = [];
const setSetting = (k: string, value: unknown) => prisma.businessSetting.update({ where: { key: k }, data: { value: (value ?? Prisma.JsonNull) as Prisma.InputJsonValue } });
const HOUR = 3_600_000;
const wallet = async (sellerPublicId: string) => {
  const w = await prisma.sellerWallet.findFirst({ where: { seller: { publicId: sellerPublicId } } });
  return { pending: w?.pendingAmount.toFixed(0) ?? '0', available: w?.availableAmount.toFixed(0) ?? '0', blocked: w?.blockedAmount.toFixed(0) ?? '0', paidOut: w?.paidOutTotal.toFixed(0) ?? '0' };
};

let admin: { token: string; userId: bigint };
let admin2: { token: string; userId: bigint };
let finance1: { token: string; userId: bigint };
let finance2: { token: string; userId: bigint };
let support: { token: string; userId: bigint };

async function category(name: string) {
  return (await http().post('/v1/admin/categories').set(auth(admin.token)).send({ name: `${name} ${ulid().slice(-6).toLowerCase()}` }).expect(201)).body.id as string;
}
/** Commande COD confirmée puis encaissée (rapprochement des espèces : branché sur la logistique en Phase 10). */
async function paidOrder(token: string, variantId: string, quantity: number) {
  const cart = await buy(token, [{ variantId, quantity }], 'CASH_ON_DELIVERY');
  const placed = await cart.place().expect(201);
  const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: { include: { items: true } } } });
  await prisma.$transaction((tx) => recordPaymentCaptured(tx, order.id, { cashAccount: '1200-CASH-COD', amount: order.grandTotal.toFixed(0) }));
  return order;
}

beforeAll(async () => {
  await ensureBuckets();
  ({ app, otp } = await buildApp());
  prisma = createPrismaClient(DB);
  saved = await prisma.businessSetting.findMany({ where: { key: { in: SETTINGS } }, select: { key: true, value: true } });
  for (const [k, v] of Object.entries({
    'logistics.volumetric_divisor': 5000, 'logistics.weight_rounding_step_kg': '0.5', 'logistics.consolidation_enabled': true, 'cod.enabled': true, 'cod.allowed_zones': ['Z1'],
    'cod.max_order_amount': '1000000', 'seller.accept_deadline_hours': 24, 'checkout.reservation_ttl_minutes': 30, 'payout.delay_hours': 48, 'payout.min_amount': '5000',
    'payout.method_change_cooldown_hours': 24, 'payout.mode': 'MANUAL_CONTROLLED', 'payout.freeze_on_suspension': true,
  })) await setSetting(k, v);
  await flushRateLimits();
  [admin, admin2, finance1, finance2, support] = await Promise.all([staff('SUPER_ADMIN'), staff('SUPER_ADMIN'), staff('FINANCE_MANAGER'), staff('FINANCE_MANAGER'), staff('SUPPORT_AGENT')]);
  // Grille de livraison Z1 en vigueur (double validation)
  const card = await http().post('/v1/admin/delivery/rate-cards').set(auth(admin.token)).send({
    zoneCode: 'Z1', kind: 'CUSTOMER_PRICE', name: `Abidjan ${ulid().slice(-5)}`, validFrom: new Date().toISOString(),
    weightRanges: [{ minKg: '0', maxKg: '5', basePrice: '1500' }, { minKg: '5', maxKg: null, basePrice: '3000', pricePerExtraKg: '400' }], surcharges: [],
  }).expect(201);
  await http().post(`/v1/admin/delivery/rate-cards/${card.body.id}/approve`).set(auth(admin2.token)).expect(200);
}, 120_000);
afterAll(async () => {
  for (const s of saved) await setSetting(s.key, s.value);
  await app.close();
  await prisma.$disconnect();
});
beforeEach(flushRateLimits);

describe('Règles de commission', () => {
  it('proposition, double validation, chevauchement refusé, nouvelle version bornant l’ancienne, simulateur', async () => {
    const cat = await category('Cosmétiques');
    const seller = await approvedSeller(admin.token);
    const p = await product(seller, admin.token, cat, '20000', 5);
    const rule = { ruleType: 'CATEGORY', categoryId: cat, ratePercent: '10', validFrom: new Date().toISOString(), note: 'Taux de lancement cosmétiques' };

    expect((await http().post('/v1/admin/commission-rules').set(auth(admin.token)).send({ ...rule, validFrom: '2020-01-01T00:00:00Z' }).expect(422)).body.error.code).toBe('RETROACTIVE_RULE');
    await http().post('/v1/admin/commission-rules').set(auth(admin.token)).send({ ...rule, productId: p.id }).expect(422);
    await http().post('/v1/admin/commission-rules').set(auth(support.token)).send(rule).expect(403);
    const created = await http().post('/v1/admin/commission-rules').set(auth(finance1.token)).send(rule).expect(201);
    expect(created.body).toMatchObject({ status: 'PENDING_APPROVAL', version: 1, category: { id: cat } });
    await http().post(`/v1/admin/commission-rules/${created.body.id}/approve`).set(auth(finance2.token)).expect(403); // la finance propose, n'approuve pas
    const own = await http().post('/v1/admin/commission-rules').set(auth(admin.token)).send({ ...rule, ruleType: 'PRODUCT', productId: p.id, categoryId: undefined, ratePercent: '7' }).expect(201);
    expect((await http().post(`/v1/admin/commission-rules/${own.body.id}/approve`).set(auth(admin.token)).expect(403)).body.error.code).toBe('MAKER_CHECKER');
    await http().post(`/v1/admin/commission-rules/${own.body.id}/reject`).set(auth(admin2.token)).send({ reason: 'Pas de taux produit pour l’instant' }).expect(200);
    await http().post(`/v1/admin/commission-rules/${created.body.id}/approve`).set(auth(admin.token)).expect(200);

    const sim = await http().get('/v1/admin/commission-rules/simulate').query({ productId: p.id }).set(auth(finance1.token)).expect(200);
    expect(sim.body).toMatchObject({ rule: { id: created.body.id, ruleType: 'CATEGORY', ratePercent: '10' }, example: { price: '20000', commission: '2000', sellerNet: '18000' } });

    const dup = await http().post('/v1/admin/commission-rules').set(auth(finance1.token)).send({ ...rule, ratePercent: '9' }).expect(201);
    expect((await http().post(`/v1/admin/commission-rules/${dup.body.id}/approve`).set(auth(admin.token)).expect(409)).body.error.code).toBe('COMMISSION_RULE_OVERLAP');

    const from = new Date(Date.now() + 2000);
    const v2 = await http().post('/v1/admin/commission-rules').set(auth(finance1.token)).send({ ...rule, ratePercent: '8', validFrom: from.toISOString(), supersedes: created.body.id }).expect(201);
    expect(v2.body.version).toBe(2);
    await http().post(`/v1/admin/commission-rules/${v2.body.id}/approve`).set(auth(admin.token)).expect(200);
    const v1 = await prisma.commissionRule.findUniqueOrThrow({ where: { publicId: created.body.id } });
    expect(v1.validTo?.getTime()).toBe(from.getTime());
    expect((await http().get('/v1/admin/commission-rules/simulate').query({ productId: p.id }).set(auth(finance1.token)).expect(200)).body.rule.ratePercent).toBe('10');
    const later = await http().get('/v1/admin/commission-rules/simulate').query({ productId: p.id, date: new Date(Date.now() + 10_000).toISOString() }).set(auth(finance1.token)).expect(200);
    expect(later.body).toMatchObject({ rule: { id: v2.body.id, ratePercent: '8' }, example: { commission: '1600' } });
    expect(await prisma.auditLog.count({ where: { resourceId: { in: [created.body.id, v2.body.id] }, action: { startsWith: 'commission_rules.' } } })).toBe(4);
  });
});

describe('Grand livre, règle des 48 h, retenues, reversements', () => {
  let seller: Awaited<ReturnType<typeof approvedSeller>>;
  let variantId: string;

  beforeAll(async () => {
    const cat = await category('Électroménager');
    seller = await approvedSeller(admin.token);
    const p = await product(seller, admin.token, cat, '20000', 20);
    variantId = p.variantId;
    const catId = BigInt(cat);
    const past = new Date(Date.now() - 60_000);
    await prisma.commissionRule.create({ data: { publicId: ulid(), ruleType: 'CATEGORY', categoryId: catId, ratePercent: '10', validFrom: past, status: 'ACTIVE', createdBy: admin.userId, approvedBy: admin2.userId, approvedAt: past } });
  });

  it('cycle complet : encaissement → livraison → 48 h → retenue → disponible → reversement contrôlé', async () => {
    const c = await customer();
    const order = await paidOrder(c.token, variantId, 2);
    const item = order.subOrders[0]!.items[0]!;
    const fee = order.deliveryFeeTotal.toFixed(0);

    // Encaissement : partie double, dû vendeur en attente = 40 000 − 10 %
    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { idempotencyKey: `payment_captured:order:${order.id}` }, include: { lines: { include: { account: true } } } });
    const lines = entry.lines.map((l) => [l.account.code, l.debit.toFixed(0), l.credit.toFixed(0)]);
    expect(lines).toEqual(expect.arrayContaining([['1200-CASH-COD', order.grandTotal.toFixed(0), '0'], ['2100-SELLER-PENDING', '0', '36000'], ['4100-REV-COMMISSION', '0', '4000'], ['4200-REV-DELIVERY', '0', fee]]));
    expect(await wallet(seller.sellerPublicId)).toEqual({ pending: '36000', available: '0', blocked: '0', paidOut: '0' });
    // Idempotence et contrôle du montant
    expect((await prisma.$transaction((tx) => recordPaymentCaptured(tx, order.id, { cashAccount: '1200-CASH-COD', amount: order.grandTotal.toFixed(0) }))).created).toBe(false);
    await expect(prisma.$transaction((tx) => recordPaymentCaptured(tx, order.id, { cashAccount: '1200-CASH-COD', amount: '100' }))).rejects.toBeInstanceOf(FinanceError);
    expect((await wallet(seller.sellerPublicId)).pending).toBe('36000');
    // Grand livre immuable
    await expect(prisma.journalEntryLine.update({ where: { id: entry.lines[0]!.id }, data: { debit: '1' } })).rejects.toThrow();

    // Livraison confirmée il y a 47 h : pas encore disponible
    const deliveredAt = new Date(Date.now() - 47 * HOUR);
    expect((await prisma.$transaction((tx) => recordDeliveryConfirmed(tx, order.subOrders[0]!.id, deliveredAt))).created).toBe(1);
    expect((await prisma.$transaction((tx) => recordDeliveryConfirmed(tx, order.subOrders[0]!.id, deliveredAt))).created).toBe(0);
    await releaseEligibleFunds(prisma, new Date());
    expect((await prisma.payoutEligibility.findUniqueOrThrow({ where: { orderItemId: item.id } })).status).toBe('WAITING');

    // Retenue avant échéance (support) : bornée au net de la ligne ; levée réservée à la finance
    const itemPublicId = item.publicId;
    expect((await http().post('/v1/admin/finance/holds').set(auth(support.token)).send({ orderItemId: itemPublicId, amount: '36001', reasonType: 'DISPUTE', reasonText: 'Litige client ouvert' }).expect(422)).body.error.code).toBe('HOLD_EXCEEDS_LINE');
    const hold = await http().post('/v1/admin/finance/holds').set(auth(support.token)).send({ orderItemId: itemPublicId, amount: '6000', reasonType: 'DISPUTE', reasonText: 'Litige client ouvert' }).expect(201);
    await http().post(`/v1/admin/finance/holds/${hold.body.id}/release`).set(auth(support.token)).send({ reason: 'Litige clos' }).expect(403);

    // Échéance passée : 30 000 disponibles, 6 000 bloqués
    await releaseEligibleFunds(prisma, new Date(Date.now() + 2 * HOUR));
    expect(await prisma.payoutEligibility.findUniqueOrThrow({ where: { orderItemId: item.id } })).toMatchObject({ status: 'ELIGIBLE' });
    expect(await wallet(seller.sellerPublicId)).toEqual({ pending: '0', available: '30000', blocked: '6000', paidOut: '0' });
    await http().post(`/v1/admin/finance/holds/${hold.body.id}/release`).set(auth(finance1.token)).send({ reason: 'Litige clos en faveur du vendeur' }).expect(200);
    await http().post(`/v1/admin/finance/holds/${hold.body.id}/release`).set(auth(finance1.token)).send({ reason: 'Encore une fois' }).expect(409);
    expect(await wallet(seller.sellerPublicId)).toMatchObject({ available: '36000', blocked: '0' });
    // Retenue sur des fonds déjà disponibles : bloqués immédiatement
    await http().post('/v1/admin/finance/holds').set(auth(finance1.token)).send({ orderItemId: itemPublicId, amount: '1000', reasonType: 'RETURN', reasonText: 'Demande de retour en cours' }).expect(201);
    expect(await wallet(seller.sellerPublicId)).toMatchObject({ available: '35000', blocked: '1000' });

    // Vues vendeur
    const w = await http().get('/v1/seller/finance/wallet').set(auth(seller.token)).expect(200);
    expect(w.body).toMatchObject({ pending: '0', available: '35000', blocked: '1000', payoutsInProgress: '0' });
    const comm = await http().get('/v1/seller/finance/commissions').set(auth(seller.token)).expect(200);
    expect(comm.body.data[0]).toMatchObject({ base: '40000', ratePercent: '10', commission: '4000', sellerNet: '36000', ruleType: 'CATEGORY' });
    expect((await http().get('/v1/seller/finance/holds').set(auth(seller.token)).expect(200)).body.map((h: { status: string }) => h.status).sort()).toEqual(['ACTIVE', 'RELEASED']);
    expect((await http().get('/v1/seller/finance/entries').set(auth(seller.token)).expect(200)).body.data.length).toBeGreaterThanOrEqual(5);
    const other = await approvedSeller(admin.token);
    expect((await http().get('/v1/seller/finance/wallet').set(auth(other.token)).expect(200)).body.available).toBe('0');
    await http().get('/v1/admin/finance/journal').set(auth(seller.token)).expect(403);

    // Moyens de reversement : chiffrés, masqués, vérifiés par la finance, délai de sécurité
    const m1 = await http().post('/v1/seller/finance/payout-methods').set(auth(seller.token)).send({ method: 'WAVE', accountHolder: 'Koné Mariam', accountIdentifier: '0707123456' }).expect(201);
    expect(m1.body).toMatchObject({ status: 'PENDING_VERIFICATION', accountMasked: '•••• 3456' });
    expect(JSON.stringify(m1.body)).not.toContain('0707123456');
    const stored = await prisma.sellerPayoutMethod.findUniqueOrThrow({ where: { publicId: m1.body.id } });
    expect(stored.accountIdentifierEnc).not.toContain('0707123456');
    expect((await http().post(`/v1/admin/payout-methods/${m1.body.id}/reveal`).set(auth(finance1.token)).expect(200)).body.accountIdentifier).toBe('+2250707123456');
    await http().post(`/v1/admin/payout-methods/${m1.body.id}/verify`).set(auth(finance1.token)).expect(200);
    const req = (body: Record<string, unknown>, k = key()) => http().post('/v1/seller/finance/payouts').set(auth(seller.token)).set('Idempotency-Key', k).send(body);
    expect((await req({ amount: '20000', payoutMethodId: m1.body.id }).expect(422)).body.error.code).toBe('METHOD_COOLDOWN');

    await setSetting('payout.method_change_cooldown_hours', 0);
    const m2 = await http().post('/v1/seller/finance/payout-methods').set(auth(seller.token)).send({ method: 'ORANGE_MONEY', accountHolder: 'Koné Mariam', accountIdentifier: '0758001122' }).expect(201);
    expect((await req({ amount: '20000', payoutMethodId: m2.body.id }).expect(422)).body.error.code).toBe('METHOD_NOT_ACTIVE');
    await http().post(`/v1/admin/payout-methods/${m2.body.id}/verify`).set(auth(finance2.token)).expect(200);

    await http().post('/v1/seller/finance/payouts').set(auth(seller.token)).send({ amount: '20000', payoutMethodId: m2.body.id }).expect(400);
    expect((await req({ amount: '3000', payoutMethodId: m2.body.id }).expect(422)).body.error.code).toBe('PAYOUT_BELOW_MINIMUM');
    expect((await req({ amount: '35001', payoutMethodId: m2.body.id }).expect(422)).body.error.code).toBe('INSUFFICIENT_AVAILABLE');
    const k = key();
    const payout = await req({ amount: '20000', payoutMethodId: m2.body.id }, k).expect(201);
    expect(payout.body).toMatchObject({ status: 'REQUESTED', amount: '20000' });
    expect((await req({ amount: '20000', payoutMethodId: m2.body.id }, k).expect(201)).body.id).toBe(payout.body.id);
    expect((await req({ amount: '15001', payoutMethodId: m2.body.id }).expect(422)).body.error.code).toBe('INSUFFICIENT_AVAILABLE'); // 35 000 − 20 000 en cours

    // Traitement : préparation → approbation par une autre personne → exécution constatée
    const pid = payout.body.id;
    await http().post(`/v1/admin/payouts/${pid}/approve`).set(auth(finance1.token)).expect(409);
    await http().post(`/v1/admin/payouts/${pid}/prepare`).set(auth(finance1.token)).expect(200);
    await http().post(`/v1/seller/finance/payouts/${pid}/cancel`).set(auth(seller.token)).expect(409);
    expect((await http().post(`/v1/admin/payouts/${pid}/approve`).set(auth(finance1.token)).expect(403)).body.error.code).toBe('MAKER_CHECKER');
    await http().post(`/v1/admin/payouts/${pid}/approve`).set(auth(finance2.token)).expect(200);
    await http().post(`/v1/admin/payouts/${pid}/mark-paid`).set(auth(finance1.token)).send({ sourceAccount: '1300-BANK' }).expect(422);
    const paid = await http().post(`/v1/admin/payouts/${pid}/mark-paid`).set(auth(finance1.token)).send({ operatorReference: 'OM-CI-2611-778899', sourceAccount: '1300-BANK' }).expect(200);
    expect(paid.body).toMatchObject({ status: 'PAID', operatorReference: 'OM-CI-2611-778899' });
    await http().post(`/v1/admin/payouts/${pid}/mark-paid`).set(auth(finance1.token)).send({ operatorReference: 'OM-CI-2611-778899', sourceAccount: '1300-BANK' }).expect(409);
    expect(await wallet(seller.sellerPublicId)).toEqual({ pending: '0', available: '15000', blocked: '1000', paidOut: '20000' });
    expect(await prisma.journalEntry.count({ where: { eventType: 'payout.paid', refId: (await prisma.sellerPayout.findUniqueOrThrow({ where: { publicId: pid } })).id } })).toBe(1);

    // Retenue supérieure au disponible restant : refusée, rien n'est enregistré
    const before = await prisma.payoutHold.count({ where: { orderItemId: item.id } });
    expect((await http().post('/v1/admin/finance/holds').set(auth(finance1.token)).send({ orderItemId: itemPublicId, amount: '16000', reasonType: 'FRAUD', reasonText: 'Suspicion de fraude' }).expect(409)).body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await prisma.payoutHold.count({ where: { orderItemId: item.id } })).toBe(before);

    // Échec d'un reversement : aucune écriture, solde inchangé
    const p2 = await req({ amount: '10000', payoutMethodId: m2.body.id }).expect(201);
    await http().post(`/v1/admin/payouts/${p2.body.id}/prepare`).set(auth(finance1.token)).expect(200);
    await http().post(`/v1/admin/payouts/${p2.body.id}/fail`).set(auth(finance2.token)).send({ reason: 'Numéro Orange Money inactif' }).expect(200);
    expect((await http().get(`/v1/admin/payouts/${p2.body.id}`).set(auth(finance1.token)).expect(200)).body).toMatchObject({ status: 'FAILED', wallet: { available: '15000' }, attempts: [{ attempt: 1, status: 'FAILED' }] });

    // Balance équilibrée et portefeuilles conformes au grand livre
    const tb = await http().get('/v1/admin/finance/trial-balance').set(auth(finance1.token)).expect(200);
    expect(tb.body.totals.balanced).toBe(true);
    expect((await http().get('/v1/admin/finance/wallets/verification').set(auth(finance1.token)).expect(200)).body.mismatches).toEqual([]);
    const journal = await http().get('/v1/admin/finance/journal').query({ sellerId: seller.sellerPublicId }).set(auth(finance1.token)).expect(200);
    expect(journal.body.data.map((e: { eventType: string }) => e.eventType)).toEqual(expect.arrayContaining(['payment.captured', 'payout.eligible', 'payout.blocked', 'hold.released', 'hold.created', 'payout.paid']));
  });

  it('commande annulée avant l’encaissement : la somme reçue est due au client, rien au vendeur', async () => {
    const c = await customer();
    const cart = await buy(c.token, [{ variantId, quantity: 1 }], 'CASH_ON_DELIVERY');
    const placed = await cart.place().expect(201);
    const order = await prisma.order.findUniqueOrThrow({ where: { publicId: placed.body.orderId }, include: { subOrders: true } });
    const before = await wallet(seller.sellerPublicId);
    await http().post(`/v1/seller/orders/${order.subOrders[0]!.publicId}/actions`).set(auth(seller.token)).send({ action: 'reject', reason: 'Produit endommagé' }).expect(200);
    await prisma.$transaction((tx) => recordPaymentCaptured(tx, order.id, { cashAccount: '1200-CASH-COD', amount: order.grandTotal.toFixed(0) }));
    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { idempotencyKey: `payment_captured:order:${order.id}` }, include: { lines: { include: { account: true } } } });
    expect(entry.lines.map((l) => [l.account.code, l.debit.toFixed(0), l.credit.toFixed(0)])).toEqual([['1200-CASH-COD', order.grandTotal.toFixed(0), '0'], ['2200-CUSTOMER-REFUND', '0', order.grandTotal.toFixed(0)]]);
    expect(await wallet(seller.sellerPublicId)).toEqual(before);
  });

  it('livraison récente : fonds en attente laissés au worker (tâche planifiée des 48 h)', async () => {
    const c = await customer();
    const order = await paidOrder(c.token, variantId, 1);
    await prisma.$transaction((tx) => recordDeliveryConfirmed(tx, order.subOrders[0]!.id, new Date(Date.now() - HOUR)));
    const e = await prisma.payoutEligibility.findUniqueOrThrow({ where: { orderItemId: order.subOrders[0]!.items[0]!.id } });
    expect(e).toMatchObject({ status: 'WAITING', paymentReconciled: true });
    expect(e.eligibleAt.getTime()).toBe(e.deliveryConfirmedAt.getTime() + 48 * HOUR);
    expect((await verifyWallets(prisma)).mismatches).toEqual([]);
  });
});
