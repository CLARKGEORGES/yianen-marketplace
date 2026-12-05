// Grand livre en partie double et cycle des fonds vendeurs (Phase 8).
// Tests : e2e de l'API (finance.e2e-spec) et du worker (finance-maintenance.e2e-spec).
import {
  ACCOUNTS, assertBalanced, computeEligibility, computeEligibleAt, dec, paymentCapturedEntry, sellerTransferEntry, sum, walletDelta,
  type Dec, type MoneyInput, type WalletBucketCode,
} from '@yianen/domain';
import type { Prisma, PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import type { Tx } from './index';

export class FinanceError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409) { super(message); }
}

export async function setting<T>(tx: Tx | PrismaClient, key: string): Promise<T | null> {
  const s = await tx.businessSetting.findUnique({ where: { key } });
  return (s?.value ?? null) as T | null;
}

export interface PostLine {
  account: string; debit?: MoneyInput; credit?: MoneyInput;
  sellerId?: bigint; orderId?: bigint; subOrderId?: bigint; orderItemId?: bigint;
}
export interface PostInput {
  eventType: string; description: string; idempotencyKey: string; lines: PostLine[];
  refType?: string; refId?: bigint; createdBy?: bigint | null; entryDate?: Date; reversesEntryId?: bigint;
  /** Mouvements de portefeuille sans compte propre (ex. total reversé). */
  paidOut?: { sellerId: bigint; amount: MoneyInput };
}

const BUCKET_FIELD: Record<WalletBucketCode | 'PAID_OUT', 'pendingAmount' | 'availableAmount' | 'blockedAmount' | 'debtAmount' | 'paidOutTotal'> = {
  PENDING: 'pendingAmount', AVAILABLE: 'availableAmount', BLOCKED: 'blockedAmount', DEBT: 'debtAmount', PAID_OUT: 'paidOutTotal',
};

/**
 * Écriture comptable : équilibre vérifié, idempotente (clé unique), lignes immuables (droits MySQL + triggers).
 * Le portefeuille vendeur (projection) est mis à jour dans la même transaction ; une contrainte SQL interdit tout solde négatif.
 */
export async function postEntry(tx: Tx, input: PostInput): Promise<{ entryId: bigint; created: boolean }> {
  const existing = await tx.journalEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { entryId: existing.id, created: false };
  const norm = assertBalanced(input.lines.map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, sellerId: l.sellerId?.toString() })));
  const accounts = await tx.financialAccount.findMany({ where: { code: { in: [...new Set(input.lines.map((l) => l.account))] } } });
  const accountId = new Map(accounts.map((a) => [a.code, a.id]));
  for (const l of input.lines) if (!accountId.has(l.account)) throw new FinanceError('ACCOUNT_UNKNOWN', `Compte ${l.account} absent du plan de comptes`, 500);

  const entry = await tx.journalEntry.create({
    data: {
      publicId: ulid(), entryDate: input.entryDate ?? new Date(), eventType: input.eventType, refType: input.refType ?? null, refId: input.refId ?? null,
      description: input.description, idempotencyKey: input.idempotencyKey, createdBy: input.createdBy ?? null, reversesEntryId: input.reversesEntryId ?? null,
    },
  });
  await tx.journalEntryLine.createMany({
    data: input.lines.map((l, i) => ({
      journalEntryId: entry.id, accountId: accountId.get(l.account)!, sellerId: l.sellerId ?? null, orderId: l.orderId ?? null, subOrderId: l.subOrderId ?? null,
      orderItemId: l.orderItemId ?? null, debit: norm[i]!.debit.toFixed(2), credit: norm[i]!.credit.toFixed(2),
    })),
  });

  // Projection portefeuille : un mouvement par vendeur et par compartiment
  const deltas = new Map<string, { sellerId: bigint; bucket: WalletBucketCode | 'PAID_OUT'; amount: Dec }>();
  input.lines.forEach((l, i) => {
    const d = walletDelta(l.account, norm[i]!.debit, norm[i]!.credit);
    if (!d) return;
    if (!l.sellerId) throw new FinanceError('SELLER_DIMENSION_MISSING', `Ligne ${l.account} sans vendeur`, 500);
    const k = `${l.sellerId}|${d.bucket}`;
    const cur = deltas.get(k);
    deltas.set(k, { sellerId: l.sellerId, bucket: d.bucket, amount: cur ? cur.amount.plus(d.amount) : d.amount });
  });
  if (input.paidOut) deltas.set(`${input.paidOut.sellerId}|PAID_OUT`, { sellerId: input.paidOut.sellerId, bucket: 'PAID_OUT', amount: dec(input.paidOut.amount) });
  for (const d of deltas.values()) {
    if (d.amount.isZero()) continue;
    await tx.$executeRaw`INSERT IGNORE INTO seller_wallets (seller_id, currency, updated_at) VALUES (${d.sellerId}, 'XOF', NOW(3))`;
    try {
      await tx.sellerWallet.update({ where: { sellerId: d.sellerId }, data: { [BUCKET_FIELD[d.bucket]]: { increment: d.amount.toFixed(2) }, lastEntryId: entry.id, version: { increment: 1 } } });
    } catch (e) {
      // Contrainte SQL chk_wallet_non_negative : aucun solde vendeur ne peut devenir négatif
      if (e instanceof Error && /chk_wallet_non_negative/.test(e.message)) throw new FinanceError('INSUFFICIENT_FUNDS', 'Solde vendeur insuffisant pour cette opération');
      throw e;
    }
    await tx.walletEntry.create({ data: { sellerId: d.sellerId, bucket: d.bucket, amount: d.amount.toFixed(2), journalEntryId: entry.id, refType: input.refType ?? null, refId: input.refId ?? null } });
  }
  return { entryId: entry.id, created: true };
}

/** Lignes de commande et leurs montants figés (net vendeur et commission, ajustements compris). */
async function itemAmounts(tx: Tx, where: Prisma.OrderItemWhereInput) {
  const items = await tx.orderItem.findMany({ where, include: { commissions: true, subOrder: true }, orderBy: { id: 'asc' } });
  return items.map((i) => ({
    item: i, sellerId: i.subOrder.sellerId, subOrderId: i.subOrderId,
    net: sum(i.commissions.map((c) => c.sellerNetAmount.toString())), commission: sum(i.commissions.map((c) => c.commissionAmount.toString())),
    paidByCustomer: dec(i.lineTotal.toString()), platformDiscount: dec(i.platformDiscount.toString()),
  }));
}

const captureKey = (orderId: bigint) => `payment_captured:order:${orderId}`;
export const isPaymentCaptured = async (tx: Tx | PrismaClient, orderId: bigint) => !!(await tx.journalEntry.findUnique({ where: { idempotencyKey: captureKey(orderId) } }));

/**
 * Encaissement confirmé.
 *  - PREPAID (paiement vérifié auprès du PSP, Phase 9) : le client a payé le total ; les articles déjà annulés lui sont dus.
 *  - COD (espèces remises au hub et rapprochées) : le client n'a payé que ce qui lui a été livré ;
 *    un manque de caisse accepté par la finance (`lossAmount`) est passé en charge, jamais au détriment du vendeur.
 */
export async function recordPaymentCaptured(tx: Tx, orderId: bigint, opts: { cashAccount: string; amount: MoneyInput; at?: Date; actorId?: bigint | null; mode?: 'PREPAID' | 'COD'; lossAmount?: MoneyInput }) {
  const mode = opts.mode ?? 'PREPAID';
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  const rows = await itemAmounts(tx, { subOrder: { orderId } });
  const active = rows.filter((r) => r.item.status === 'ACTIVE');
  const cancelled = rows.filter((r) => r.item.status !== 'ACTIVE');
  const delivery = dec(order.deliveryFeeTotal.toString());
  const expected = mode === 'PREPAID' ? dec(order.grandTotal.toString()) : active.length === 0 ? dec(0) : sum(active.map((r) => r.paidByCustomer)).plus(delivery);
  if (!dec(opts.amount).equals(expected)) {
    throw new FinanceError('AMOUNT_MISMATCH', `Montant encaissé ${dec(opts.amount).toFixed(0)} ≠ montant dû ${expected.toFixed(0)} : rapprochement manuel requis`);
  }
  if (mode === 'COD' && active.length === 0) throw new FinanceError('NOTHING_TO_CAPTURE', 'Aucun article livré : rien à encaisser');
  const refundDue = mode === 'COD' ? dec(0) : sum(cancelled.map((r) => r.paidByCustomer)).plus(active.length === 0 ? delivery : 0);
  let lines: PostLine[];
  if (active.length === 0) {
    // Tout a été annulé avant l'encaissement : la somme reçue est intégralement due au client
    lines = [{ account: opts.cashAccount, debit: opts.amount, orderId }, { account: ACCOUNTS.customerRefund, credit: opts.amount, orderId }];
  } else {
    const base = paymentCapturedEntry({
      cashAccount: opts.cashAccount, amountReceived: dec(opts.amount).minus(refundDue), deliveryFee: delivery,
      items: active.map((r) => ({ orderItemId: r.item.id.toString(), sellerId: r.sellerId.toString(), sellerNet: r.net, commission: r.commission, platformDiscount: r.platformDiscount })),
    });
    lines = base.map((l) => {
      const row = l.orderItemId ? active.find((r) => r.item.id.toString() === l.orderItemId) : undefined;
      return { account: l.account, debit: l.debit, credit: l.credit, sellerId: l.sellerId ? BigInt(l.sellerId) : undefined, orderId, subOrderId: row?.subOrderId, orderItemId: row?.item.id };
    });
    if (refundDue.gt(0)) {
      // Articles annulés avant l'encaissement : leur part est due au client (remboursement, Phase 9)
      const cash = lines.find((l) => l.account === opts.cashAccount)!;
      cash.debit = dec(cash.debit!).plus(refundDue);
      lines.push({ account: ACCOUNTS.customerRefund, credit: refundDue, orderId });
    }
    const loss = dec(opts.lossAmount ?? 0);
    if (loss.gt(0)) {
      // Manque de caisse : la trésorerie reçue est moindre, l'écart est une charge de YIANEN
      const cash = lines.find((l) => l.account === opts.cashAccount)!;
      if (loss.gt(dec(cash.debit!))) throw new FinanceError('INVALID_AMOUNT', 'Manque supérieur à l’encaissement');
      cash.debit = dec(cash.debit!).minus(loss);
      lines.push({ account: ACCOUNTS.cashDiscrepancy, debit: loss, orderId });
    }
  }
  return postEntry(tx, {
    eventType: 'payment.captured', refType: 'order', refId: orderId, description: `Encaissement de la commande ${order.orderNumber}`,
    idempotencyKey: captureKey(orderId), lines, entryDate: opts.at, createdBy: opts.actorId ?? null,
  });
}

/**
 * Livraison confirmée d'une sous-commande (Phase 10) : ouvre l'éligibilité au reversement de chaque ligne,
 * échéance = confirmation + `payout.delay_hours`. Idempotent.
 */
export async function recordDeliveryConfirmed(tx: Tx, subOrderId: bigint, at: Date) {
  const delay = await setting<number>(tx, 'payout.delay_hours');
  const eligibleAt = computeEligibleAt(at, delay);
  const sub = await tx.subOrder.findUniqueOrThrow({ where: { id: subOrderId } });
  await tx.subOrder.update({ where: { id: subOrderId }, data: { deliveredConfirmedAt: sub.deliveredConfirmedAt ?? at } });
  const reconciled = await isPaymentCaptured(tx, sub.orderId);
  let created = 0;
  for (const r of await itemAmounts(tx, { subOrderId, status: 'ACTIVE' })) {
    const exists = await tx.payoutEligibility.findUnique({ where: { orderItemId: r.item.id } });
    if (exists) continue;
    await tx.payoutEligibility.create({ data: { orderItemId: r.item.id, sellerId: r.sellerId, deliveryConfirmedAt: at, eligibleAt, grossNetAmount: r.net.toFixed(2), paymentReconciled: reconciled } });
    created++;
  }
  return { created, eligibleAt };
}

const activeHoldsTotal = async (tx: Tx, orderItemId: bigint) =>
  sum((await tx.payoutHold.findMany({ where: { orderItemId, status: 'ACTIVE' } })).map((h) => h.amount.toString()));

/** Tâche « 48 h » : fonds échus, paiement rapproché, vendeur non gelé → disponibles (hors montants bloqués). */
export async function releaseEligibleFunds(prisma: PrismaClient, now = new Date(), limit = 200): Promise<number> {
  const due = await prisma.payoutEligibility.findMany({ where: { status: 'WAITING', eligibleAt: { lte: now } }, select: { id: true }, take: limit, orderBy: { eligibleAt: 'asc' } });
  const freezeOnSuspension = (await setting<boolean>(prisma, 'payout.freeze_on_suspension')) ?? true;
  let released = 0;
  for (const { id } of due) {
    const ok = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM payout_eligibilities WHERE id = ${id} AND status = 'WAITING' FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return false;
      const e = await tx.payoutEligibility.findUniqueOrThrow({ where: { id }, include: { seller: true, orderItem: { include: { subOrder: true } } } });
      const reconciled = e.paymentReconciled || (await isPaymentCaptured(tx, e.orderItem.subOrder.orderId));
      const holds = await activeHoldsTotal(tx, e.orderItemId);
      const r = computeEligibility({
        sellerNet: e.grossNetAmount.toString(), deliveryConfirmedAt: e.deliveryConfirmedAt, delayHours: Math.round((e.eligibleAt.getTime() - e.deliveryConfirmedAt.getTime()) / 3_600_000),
        now, paymentReconciled: reconciled, activeHolds: [holds], sellerPayoutsFrozen: freezeOnSuspension && e.seller.status === 'SUSPENDED',
      });
      if (r.status === 'WAITING') {
        if (reconciled !== e.paymentReconciled) await tx.payoutEligibility.update({ where: { id }, data: { paymentReconciled: reconciled } });
        return false;
      }
      const dims = { sellerId: e.sellerId, orderId: e.orderItem.subOrder.orderId, subOrderId: e.orderItem.subOrderId, orderItemId: e.orderItemId };
      const toLines = (from: string, to: string, amount: Dec): PostLine[] =>
        sellerTransferEntry(from, to, amount, e.sellerId.toString()).map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, ...dims }));
      if (r.eligibleAmount.gt(0)) {
        await postEntry(tx, { eventType: 'payout.eligible', refType: 'order_item', refId: e.orderItemId, description: 'Fonds disponibles (délai après livraison écoulé)', idempotencyKey: `eligible:item:${e.orderItemId}`, lines: toLines(ACCOUNTS.sellerPending, ACCOUNTS.sellerAvailable, r.eligibleAmount) });
      }
      if (r.blockedAmount.gt(0)) {
        await postEntry(tx, { eventType: 'payout.blocked', refType: 'order_item', refId: e.orderItemId, description: 'Fonds bloqués (retenue active à l’échéance)', idempotencyKey: `eligible-blocked:item:${e.orderItemId}`, lines: toLines(ACCOUNTS.sellerPending, ACCOUNTS.sellerBlocked, r.blockedAmount) });
      }
      await tx.payoutEligibility.update({ where: { id }, data: { status: r.status, eligibleAmount: r.eligibleAmount.toFixed(2), blockedAmount: r.blockedAmount.toFixed(2), paymentReconciled: true, releasedAt: now } });
      return true;
    });
    if (ok) released++;
  }
  return released;
}

/**
 * Retenue sur une ligne (litige, retour, fraude…) : limitée au net de la ligne, retenues actives comprises.
 * Si les fonds sont déjà disponibles, ils passent immédiatement en « bloqué » ; sinon la retenue s'applique à l'échéance.
 */
export async function createHold(tx: Tx, input: { orderItemId: bigint; amount: MoneyInput; reasonType: 'DISPUTE' | 'RETURN' | 'FRAUD' | 'UNRECONCILED' | 'OTHER'; reasonText: string; createdBy: bigint | null }) {
  const [row] = await itemAmounts(tx, { id: input.orderItemId });
  if (!row) throw new FinanceError('NOT_FOUND', 'Ligne de commande introuvable', 404);
  await tx.$queryRaw`SELECT id FROM order_items WHERE id = ${input.orderItemId} FOR UPDATE`;
  const amount = dec(input.amount);
  const already = await activeHoldsTotal(tx, input.orderItemId);
  if (amount.plus(already).gt(row.net)) throw new FinanceError('HOLD_EXCEEDS_LINE', `Retenue limitée au net de la ligne (${row.net.minus(already).toFixed(0)} FCFA restants)`, 422);
  const hold = await tx.payoutHold.create({
    data: { publicId: ulid(), sellerId: row.sellerId, subOrderId: row.subOrderId, orderItemId: input.orderItemId, amount: amount.toFixed(2), reasonType: input.reasonType, reasonText: input.reasonText, createdBy: input.createdBy },
  });
  const e = await tx.payoutEligibility.findUnique({ where: { orderItemId: input.orderItemId } });
  if (e && (e.status === 'ELIGIBLE' || e.status === 'BLOCKED')) {
    if (dec(e.eligibleAmount.toString()).lt(amount)) throw new FinanceError('FUNDS_ALREADY_PAID_OUT', 'Fonds déjà reversés : traiter en dette vendeur', 409);
    await postEntry(tx, {
      eventType: 'hold.created', refType: 'payout_hold', refId: hold.id, description: `Retenue : ${input.reasonText}`, idempotencyKey: `hold:${hold.id}:block`, createdBy: input.createdBy,
      lines: sellerTransferEntry(ACCOUNTS.sellerAvailable, ACCOUNTS.sellerBlocked, amount, row.sellerId.toString()).map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, sellerId: row.sellerId, orderItemId: input.orderItemId, subOrderId: row.subOrderId })),
    });
    const eligible = dec(e.eligibleAmount.toString()).minus(amount);
    await tx.payoutEligibility.update({ where: { id: e.id }, data: { eligibleAmount: eligible.toFixed(2), blockedAmount: dec(e.blockedAmount.toString()).plus(amount).toFixed(2), status: eligible.isZero() ? 'BLOCKED' : 'ELIGIBLE' } });
  }
  return hold;
}

/** Levée d'une retenue : les fonds bloqués redeviennent disponibles (ou restent en attente si l'échéance n'est pas passée). */
export async function releaseHold(tx: Tx, holdPublicId: string, actorId: bigint, reason: string) {
  const hold = await tx.payoutHold.findUnique({ where: { publicId: holdPublicId } });
  if (!hold) throw new FinanceError('NOT_FOUND', 'Retenue introuvable', 404);
  const { count } = await tx.payoutHold.updateMany({ where: { id: hold.id, status: 'ACTIVE' }, data: { status: 'RELEASED', releasedBy: actorId, releasedAt: new Date(), releaseReason: reason } });
  if (count !== 1) throw new FinanceError('INVALID_TRANSITION', 'Retenue déjà levée');
  if (!hold.orderItemId) return hold;
  const e = await tx.payoutEligibility.findUnique({ where: { orderItemId: hold.orderItemId } });
  if (e && (e.status === 'ELIGIBLE' || e.status === 'BLOCKED')) {
    const amount = dec(hold.amount.toString());
    await postEntry(tx, {
      eventType: 'hold.released', refType: 'payout_hold', refId: hold.id, description: `Levée de retenue : ${reason}`, idempotencyKey: `hold:${hold.id}:release`, createdBy: actorId,
      lines: sellerTransferEntry(ACCOUNTS.sellerBlocked, ACCOUNTS.sellerAvailable, amount, hold.sellerId.toString()).map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, sellerId: hold.sellerId, orderItemId: hold.orderItemId!, subOrderId: hold.subOrderId ?? undefined })),
    });
    await tx.payoutEligibility.update({ where: { id: e.id }, data: { eligibleAmount: dec(e.eligibleAmount.toString()).plus(amount).toFixed(2), blockedAmount: dec(e.blockedAmount.toString()).minus(amount).toFixed(2), status: 'ELIGIBLE' } });
  }
  return hold;
}

/** Contrôle : la projection des portefeuilles correspond exactement au grand livre (à exécuter chaque nuit). */
export async function verifyWallets(prisma: PrismaClient) {
  const ledger = await prisma.$queryRaw<{ seller_id: bigint; code: string; d: string; c: string }[]>`
    SELECT l.seller_id, a.code, CAST(SUM(l.debit) AS CHAR) d, CAST(SUM(l.credit) AS CHAR) c
    FROM journal_entry_lines l JOIN financial_accounts a ON a.id = l.account_id
    WHERE l.seller_id IS NOT NULL AND a.code IN (${ACCOUNTS.sellerPending}, ${ACCOUNTS.sellerAvailable}, ${ACCOUNTS.sellerBlocked}, ${ACCOUNTS.sellerReceivable})
    GROUP BY l.seller_id, a.code`;
  const expected = new Map<string, Record<WalletBucketCode, Dec>>();
  for (const r of ledger) {
    const d = walletDelta(r.code, r.d, r.c)!;
    const cur = expected.get(r.seller_id.toString()) ?? { PENDING: dec(0), AVAILABLE: dec(0), BLOCKED: dec(0), DEBT: dec(0) };
    cur[d.bucket] = cur[d.bucket].plus(d.amount);
    expected.set(r.seller_id.toString(), cur);
  }
  const wallets = await prisma.sellerWallet.findMany();
  const mismatches: { sellerId: string; bucket: string; wallet: string; ledger: string }[] = [];
  const ids = new Set([...wallets.map((w) => w.sellerId.toString()), ...expected.keys()]);
  for (const id of ids) {
    const w = wallets.find((x) => x.sellerId.toString() === id);
    const e = expected.get(id) ?? { PENDING: dec(0), AVAILABLE: dec(0), BLOCKED: dec(0), DEBT: dec(0) };
    const actual: Record<WalletBucketCode, Dec> = { PENDING: dec(w?.pendingAmount.toString() ?? 0), AVAILABLE: dec(w?.availableAmount.toString() ?? 0), BLOCKED: dec(w?.blockedAmount.toString() ?? 0), DEBT: dec(w?.debtAmount.toString() ?? 0) };
    for (const b of ['PENDING', 'AVAILABLE', 'BLOCKED', 'DEBT'] as const) {
      if (!actual[b].equals(e[b])) mismatches.push({ sellerId: id, bucket: b, wallet: actual[b].toFixed(2), ledger: e[b].toFixed(2) });
    }
  }
  return { sellers: ids.size, mismatches };
}
