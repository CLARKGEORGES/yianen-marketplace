import {
  CommissionRule, commissionableBase, commissionReturnAdjustment, computeCommission, isRuleActiveAt, resolveCommissionRule,
} from '../src/commission';

const at = new Date('2026-12-01T10:00:00Z');
const rule = (p: Partial<CommissionRule> & Pick<CommissionRule, 'id' | 'ruleType' | 'ratePercent'>): CommissionRule => ({
  validFrom: new Date('2026-01-01T00:00:00Z'), validTo: null, status: 'ACTIVE', version: 1, ...p,
});
const ctx = { productId: 'P1', sellerId: 'S1', categoryPath: ['C-telephones', 'C-electronique'], at };

describe('resolveCommissionRule — ordre de priorité', () => {
  const all = [
    rule({ id: 'def', ruleType: 'DEFAULT', ratePercent: 10 }),
    rule({ id: 'cat-parent', ruleType: 'CATEGORY', categoryId: 'C-electronique', ratePercent: 8 }),
    rule({ id: 'cat-leaf', ruleType: 'CATEGORY', categoryId: 'C-telephones', ratePercent: 7 }),
    rule({ id: 'sc-parent', ruleType: 'SELLER_CATEGORY', sellerId: 'S1', categoryId: 'C-electronique', ratePercent: 6 }),
    rule({ id: 'prod', ruleType: 'PRODUCT', productId: 'P1', ratePercent: 5 }),
  ];

  it('1. produit', () => expect(resolveCommissionRule(all, ctx).id).toBe('prod'));
  it('2. vendeur + catégorie (en remontant l’arbre)', () =>
    expect(resolveCommissionRule(all.filter((r) => r.id !== 'prod'), ctx).id).toBe('sc-parent'));
  it('3. catégorie la plus précise', () =>
    expect(resolveCommissionRule(all.filter((r) => !['prod', 'sc-parent'].includes(r.id)), ctx).id).toBe('cat-leaf'));
  it('3bis. catégorie parente si la feuille n’a pas de règle', () =>
    expect(resolveCommissionRule(all.filter((r) => ['def', 'cat-parent'].includes(r.id)), ctx).id).toBe('cat-parent'));
  it('4. taux général', () => expect(resolveCommissionRule([all[0]!], ctx).id).toBe('def'));

  it('ignore les règles d’un autre produit ou vendeur', () => {
    const rules = [
      rule({ id: 'def', ruleType: 'DEFAULT', ratePercent: 10 }),
      rule({ id: 'other-prod', ruleType: 'PRODUCT', productId: 'P2', ratePercent: 1 }),
      rule({ id: 'other-seller', ruleType: 'SELLER_CATEGORY', sellerId: 'S2', categoryId: 'C-telephones', ratePercent: 1 }),
    ];
    expect(resolveCommissionRule(rules, ctx).id).toBe('def');
  });

  it('respecte les périodes de validité et le statut', () => {
    const rules = [
      rule({ id: 'def', ruleType: 'DEFAULT', ratePercent: 10 }),
      rule({ id: 'future', ruleType: 'PRODUCT', productId: 'P1', ratePercent: 1, validFrom: new Date('2027-01-01Z') }),
      rule({ id: 'expired', ruleType: 'PRODUCT', productId: 'P1', ratePercent: 1, validTo: new Date('2026-06-01Z') }),
      rule({ id: 'draft', ruleType: 'PRODUCT', productId: 'P1', ratePercent: 1, status: 'DRAFT' }),
    ];
    expect(resolveCommissionRule(rules, ctx).id).toBe('def');
  });

  it('validTo est exclusif', () => {
    const r = rule({ id: 'x', ruleType: 'DEFAULT', ratePercent: 1, validTo: at });
    expect(isRuleActiveAt(r, at)).toBe(false);
    expect(isRuleActiveAt(r, new Date(at.getTime() - 1))).toBe(true);
  });

  it('refuse un checkout sans règle par défaut (aucun taux implicite)', () => {
    expect(() => resolveCommissionRule([], ctx)).toThrow(expect.objectContaining({ code: 'COMMISSION_NOT_CONFIGURED' }));
  });

  it('détecte les chevauchements', () => {
    const rules = [rule({ id: 'a', ruleType: 'DEFAULT', ratePercent: 10 }), rule({ id: 'b', ruleType: 'DEFAULT', ratePercent: 12 })];
    expect(() => resolveCommissionRule(rules, ctx)).toThrow(expect.objectContaining({ code: 'COMMISSION_RULE_OVERLAP' }));
  });
});

describe('computeCommission', () => {
  it('commission arrondie, net par soustraction : base = commission + net', () => {
    const r = computeCommission(12345, '7.5'); // 925.875 -> 926
    expect(r.commissionAmount.toString()).toBe('926');
    expect(r.sellerNetAmount.toString()).toBe('11419');
    expect(r.commissionAmount.plus(r.sellerNetAmount).equals(r.baseAmount)).toBe(true);
  });

  it('accepte 0 % et 100 %', () => {
    expect(computeCommission(5000, 0).sellerNetAmount.toString()).toBe('5000');
    expect(computeCommission(5000, 100).sellerNetAmount.toString()).toBe('0');
  });

  it('rejette taux hors limites et base non entière', () => {
    expect(() => computeCommission(1000, 101)).toThrow(/Taux/);
    expect(() => computeCommission(1000, -1)).toThrow(/Taux/);
    expect(() => computeCommission('1000.50', 10)).toThrow(/entier/);
  });

  it('propriété : base = commission + net pour 2 000 combinaisons', () => {
    for (let base = 0; base < 100_000; base += 997) {
      for (const rate of ['0', '2.5', '7.25', '12.3456', '15', '33.3333']) {
        const r = computeCommission(base, rate);
        expect(r.commissionAmount.plus(r.sellerNetAmount).equals(base)).toBe(true);
        expect(r.commissionAmount.isInteger()).toBe(true);
      }
    }
  });
});

describe('commissionableBase', () => {
  it('déduit la remise vendeur, pas la remise plateforme (décision par défaut n°4)', () => {
    expect(commissionableBase({ unitPrice: 10000, quantity: 3, sellerDiscount: 2000, platformDiscount: 1500 }).toString()).toBe('28000');
  });
  it('déduit la remise plateforme si la politique l’exige', () => {
    expect(commissionableBase({ unitPrice: 10000, quantity: 3, sellerDiscount: 2000, platformDiscount: 1500, platformDiscountReducesBase: true }).toString()).toBe('26500');
  });
  it('fonctionne sans remise', () => expect(commissionableBase({ unitPrice: 2500, quantity: 2 }).toString()).toBe('5000'));
  it('remise plateforme absente avec politique active', () =>
    expect(commissionableBase({ unitPrice: 2500, quantity: 2, platformDiscountReducesBase: true }).toString()).toBe('5000'));
  it('rejette quantité ou remise invalides', () => {
    expect(() => commissionableBase({ unitPrice: 100, quantity: 0 })).toThrow(/Quantité/);
    expect(() => commissionableBase({ unitPrice: 100, quantity: 1.5 })).toThrow(/Quantité/);
    expect(() => commissionableBase({ unitPrice: 100, quantity: 1, sellerDiscount: 200 })).toThrow(/Remise/);
  });
});

describe('commissionReturnAdjustment', () => {
  const initial = computeCommission(30000, 10); // 3 unités : commission 3000, net 27000

  it('FULL : commission rendue au prorata', () => {
    const a = commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 1, mode: 'FULL' });
    expect([a.baseAmount, a.commissionAmount, a.sellerNetAmount].map(String)).toEqual(['-10000', '-1000', '-9000']);
  });
  it('NONE : YIANEN conserve sa commission, le vendeur supporte tout', () => {
    const a = commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 1, mode: 'NONE' });
    expect([a.commissionAmount, a.sellerNetAmount].map(String)).toEqual(['0', '-10000']);
  });
  it('PERCENT : remboursement partiel', () => {
    const a = commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 3, mode: 'PERCENT', refundPercent: 50 });
    expect([a.baseAmount, a.commissionAmount, a.sellerNetAmount].map(String)).toEqual(['-30000', '-1500', '-28500']);
    expect(a.commissionAmount.plus(a.sellerNetAmount).equals(a.baseAmount)).toBe(true);
  });
  it('rejette quantités et pourcentages invalides', () => {
    expect(() => commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 4, mode: 'FULL' })).toThrow(/Quantité/);
    expect(() => commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 0, mode: 'FULL' })).toThrow(/Quantité/);
    expect(() => commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 1.5, mode: 'FULL' })).toThrow(/Quantité/);
    expect(() => commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 1, mode: 'PERCENT', refundPercent: 120 })).toThrow(/Pourcentage/);
    expect(() => commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 1, mode: 'PERCENT', refundPercent: -1 })).toThrow(/Pourcentage/);
    expect(() => commissionReturnAdjustment({ initial, quantity: 3, returnedQty: 1, mode: 'PERCENT' })).toThrow();
  });
});
