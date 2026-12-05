import { assertMakerChecker, computeEligibility, computeEligibleAt, EligibilityInput, validatePayoutRequest } from '../src/payout';
import { ACCOUNTS, assertBalanced, paymentCapturedEntry, payoutPaidEntry, reversalOf, sellerTransferEntry, walletDelta } from '../src/ledger';
import { computeCommission, commissionableBase } from '../src/commission';
import { sum } from '../src/money';

const delivered = new Date('2026-12-01T09:30:00Z');
const h = (n: number) => new Date(delivered.getTime() + n * 3_600_000);
const baseInput: EligibilityInput = {
  sellerNet: 9000, deliveryConfirmedAt: delivered, delayHours: 48, now: h(48),
  paymentReconciled: true, activeHolds: [], sellerPayoutsFrozen: false,
};

describe('reversement à 48 h', () => {
  it('eligible_at = confirmation de livraison + 48 h exactement', () => {
    expect(computeEligibleAt(delivered, 48).toISOString()).toBe('2026-12-03T09:30:00.000Z');
  });
  it('exige un délai paramétré valide', () => {
    expect(() => computeEligibleAt(delivered, null)).toThrow(expect.objectContaining({ code: 'SETTING_MISSING' }));
    expect(() => computeEligibleAt(delivered, -1)).toThrow(/invalide/);
    expect(() => computeEligibleAt(delivered, 1.5)).toThrow(/invalide/);
  });
  it('éligible à l’heure exacte, pas une milliseconde avant', () => {
    expect(computeEligibility(baseInput).status).toBe('ELIGIBLE');
    const before = computeEligibility({ ...baseInput, now: new Date(h(48).getTime() - 1) });
    expect(before).toMatchObject({ status: 'WAITING', reasons: ['DELAY_NOT_ELAPSED'] });
    expect(before.pendingAmount.toString()).toBe('9000');
  });
  it('attend la livraison', () => {
    const r = computeEligibility({ ...baseInput, deliveryConfirmedAt: null });
    expect(r).toMatchObject({ status: 'WAITING', eligibleAt: null, reasons: ['NOT_DELIVERED'] });
  });
  it('attend le rapprochement du paiement (COD notamment) et le dégel du vendeur', () => {
    const r = computeEligibility({ ...baseInput, paymentReconciled: false, sellerPayoutsFrozen: true });
    expect(r.reasons).toEqual(['PAYMENT_NOT_RECONCILED', 'SELLER_FROZEN']);
  });
  it('blocage limité au montant concerné : le reste est libérable', () => {
    const r = computeEligibility({ ...baseInput, activeHolds: [2500] });
    expect(r.status).toBe('ELIGIBLE');
    expect([r.eligibleAmount, r.blockedAmount].map(String)).toEqual(['6500', '2500']);
    expect(r.reasons).toEqual(['PARTIAL_HOLD']);
  });
  it('blocage total', () => {
    const r = computeEligibility({ ...baseInput, activeHolds: [5000, 7000] });
    expect(r.status).toBe('BLOCKED');
    expect(r.blockedAmount.toString()).toBe('9000'); // plafonné au montant de la ligne
  });
  it('rejette net négatif et blocage négatif', () => {
    expect(() => computeEligibility({ ...baseInput, sellerNet: -1 })).toThrow(/dette/);
    expect(() => computeEligibility({ ...baseInput, activeHolds: [-5] })).toThrow(/blocage/);
  });

  describe('demande de reversement', () => {
    it('accepte un montant valide', () => {
      expect(validatePayoutRequest({ amount: 10000, available: 15000, sellerDebt: 0, minAmount: 5000 }).toString()).toBe('10000');
    });
    it('déduit la dette vendeur', () => {
      expect(() => validatePayoutRequest({ amount: 10000, available: 15000, sellerDebt: 6000, minAmount: 1000 })).toThrow(/disponible/);
    });
    it('contrôles', () => {
      expect(() => validatePayoutRequest({ amount: 100, available: 1000, sellerDebt: 0, minAmount: null })).toThrow(/min_amount/);
      expect(() => validatePayoutRequest({ amount: 0, available: 1000, sellerDebt: 0, minAmount: 0 })).toThrow(/invalide/);
      expect(() => validatePayoutRequest({ amount: '10.5', available: 1000, sellerDebt: 0, minAmount: 0 })).toThrow(/invalide/);
      expect(() => validatePayoutRequest({ amount: 100, available: 1000, sellerDebt: 0, minAmount: 500 })).toThrow(/minimum/);
    });
    it('séparation préparateur / approbateur', () => {
      expect(() => assertMakerChecker('u1', 'u1')).toThrow(/autre personne/);
      expect(() => assertMakerChecker('u1', 'u2')).not.toThrow();
    });
  });
});

describe('grand livre en partie double', () => {
  it('refuse les écritures déséquilibrées ou mal formées', () => {
    expect(() => assertBalanced([{ account: 'A', debit: 100 }])).toThrow(/deux lignes/);
    expect(() => assertBalanced([{ account: 'A', debit: 100 }, { account: 'B', credit: 99 }])).toThrow(/déséquilibrée/);
    expect(() => assertBalanced([{ account: 'A', debit: 100, credit: 100 }, { account: 'B', credit: 0 }])).toThrow(/OU/);
    expect(() => assertBalanced([{ account: 'A' }, { account: 'B' }])).toThrow(/OU/);
    expect(() => assertBalanced([{ account: 'A', debit: -100 }, { account: 'B', credit: -100 }])).toThrow(/négatif/);
    expect(() => assertBalanced([{ account: 'A', debit: '1.001' }, { account: 'B', credit: '1.001' }])).toThrow(/décimales/);
    expect(() => assertBalanced([{ account: 'A', debit: 1 }, { account: 'B', credit: '1.001' }])).toThrow(/décimales/);
  });

  it('extourne : inverse exactement l’écriture d’origine', () => {
    const rev = reversalOf([{ account: 'A', debit: 100 }, { account: 'B', credit: 100 }]);
    expect(rev.map((l) => [l.account, l.debit.toString(), l.credit.toString()])).toEqual([['A', '0', '100'], ['B', '100', '0']]);
  });

  it('commande multivendeur payée : écriture équilibrée et cohérente avec les commissions', () => {
    // Vendeur S1 : 2 × 10 000, remise vendeur 2 000, taux 10 % ; Vendeur S2 : 1 × 15 000, coupon YIANEN 1 500, taux 8 %
    const b1 = commissionableBase({ unitPrice: 10000, quantity: 2, sellerDiscount: 2000 });
    const b2 = commissionableBase({ unitPrice: 15000, quantity: 1, platformDiscount: 1500 });
    const c1 = computeCommission(b1, 10);
    const c2 = computeCommission(b2, 8);
    const delivery = 2300;
    const paidByCustomer = sum([b1, b2.minus(1500), delivery]); // 18 000 + 13 500 + 2 300
    const lines = paymentCapturedEntry({
      cashAccount: ACCOUNTS.pspCinetpay, amountReceived: paidByCustomer, deliveryFee: delivery,
      items: [
        { orderItemId: 'I1', sellerId: 'S1', sellerNet: c1.sellerNetAmount, commission: c1.commissionAmount, platformDiscount: 0 },
        { orderItemId: 'I2', sellerId: 'S2', sellerNet: c2.sellerNetAmount, commission: c2.commissionAmount, platformDiscount: 1500 },
      ],
    });
    expect(paidByCustomer.toString()).toBe('33800');
    const pending = lines.filter((l) => l.account === ACCOUNTS.sellerPending).map((l) => [l.sellerId, l.credit.toString()]);
    expect(pending).toEqual([['S1', '16200'], ['S2', '13800']]);
    expect(lines.find((l) => l.account === ACCOUNTS.costPromo)!.debit.toString()).toBe('1500');
  });

  it('commande sans livraison facturée, sans promo, commission nulle', () => {
    const lines = paymentCapturedEntry({
      cashAccount: ACCOUNTS.cashCod, amountReceived: 5000, deliveryFee: 0,
      items: [
        { orderItemId: 'I1', sellerId: 'S1', sellerNet: 5000, commission: 0, platformDiscount: 0 },
        { orderItemId: 'I2', sellerId: 'S1', sellerNet: 0, commission: 0, platformDiscount: 0 },
      ],
    });
    expect(lines).toHaveLength(2);
  });

  it('transferts entre sous-comptes vendeur', () => {
    const t = sellerTransferEntry(ACCOUNTS.sellerPending, ACCOUNTS.sellerAvailable, 6500, 'S1', 'I1');
    expect(t.map((l) => l.orderItemId)).toEqual(['I1', 'I1']);
    expect(sellerTransferEntry(ACCOUNTS.sellerAvailable, ACCOUNTS.sellerBlocked, 100, 'S1')[0]!.orderItemId).toBeUndefined();
    expect(() => sellerTransferEntry('X', 'X', 1, 'S1')).toThrow(/identiques/);
  });
});

describe('projection portefeuille et reversement', () => {
  it('sens des mouvements selon la nature du compte', () => {
    expect(walletDelta('2100-SELLER-PENDING', 0, 9000)).toEqual({ bucket: 'PENDING', amount: expect.objectContaining({}) });
    expect(walletDelta('2100-SELLER-PENDING', 0, 9000)!.amount.toNumber()).toBe(9000);
    expect(walletDelta('2110-SELLER-AVAILABLE', 500, 0)!.amount.toNumber()).toBe(-500);
    expect(walletDelta('2120-SELLER-BLOCKED', 0, 300)!.bucket).toBe('BLOCKED');
    expect(walletDelta('1400-SELLER-RECEIVABLE', 700, 0)!.amount.toNumber()).toBe(700);
    expect(walletDelta('4100-REV-COMMISSION', 0, 100)).toBeNull();
  });
  it('reversement : dû disponible → trésorerie autorisée uniquement, montant entier positif', () => {
    const e = payoutPaidEntry(25000, 'S1', '1300-BANK');
    expect(e.map((l) => [l.account, l.debit.toNumber(), l.credit.toNumber(), l.sellerId])).toEqual([['2110-SELLER-AVAILABLE', 25000, 0, 'S1'], ['1300-BANK', 0, 25000, undefined]]);
    expect(() => payoutPaidEntry(100, 'S1', '4100-REV-COMMISSION')).toThrow('Compte de trésorerie non autorisé');
    expect(() => payoutPaidEntry('10.5', 'S1', '1300-BANK')).toThrow('Montant de reversement invalide');
    expect(() => payoutPaidEntry(0, 'S1', '1300-BANK')).toThrow('Montant de reversement invalide');
  });
});
