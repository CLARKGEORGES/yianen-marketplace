import { commissionRuleSchema, holdCreateSchema, payoutMethodSchema, payoutPaidSchema, payoutRequestSchema } from '../src';

const U = '01HZX7Q8K2M3N4P5R6S7T8V9W0';
describe('finances', () => {
  it('règle de commission : cible cohérente avec le type, taux borné, période valide', () => {
    const base = { ratePercent: '12.5', validFrom: '2026-12-01', note: 'Lancement' };
    expect(commissionRuleSchema.parse({ ...base, ruleType: 'DEFAULT' }).ratePercent).toBe('12.5');
    expect(commissionRuleSchema.safeParse({ ...base, ruleType: 'DEFAULT', productId: U }).success).toBe(false);
    expect(commissionRuleSchema.safeParse({ ...base, ruleType: 'SELLER_CATEGORY', sellerId: U }).success).toBe(false);
    expect(commissionRuleSchema.safeParse({ ...base, ruleType: 'SELLER_CATEGORY', sellerId: U, categoryId: '12' }).success).toBe(true);
    expect(commissionRuleSchema.safeParse({ ...base, ruleType: 'DEFAULT', ratePercent: 101 }).success).toBe(false);
    expect(commissionRuleSchema.safeParse({ ...base, ruleType: 'DEFAULT', ratePercent: '5.12345' }).success).toBe(false);
    expect(commissionRuleSchema.safeParse({ ...base, ruleType: 'DEFAULT', validTo: '2026-11-01' }).success).toBe(false);
  });
  it('moyens de reversement : Mobile Money ivoirien normalisé, RIB + banque', () => {
    expect(payoutMethodSchema.parse({ method: 'WAVE', accountHolder: 'Koné Mariam', accountIdentifier: '07 07 12 34 56' }).accountIdentifier).toBe('+2250707123456');
    expect(payoutMethodSchema.safeParse({ method: 'ORANGE_MONEY', accountHolder: 'Koné Mariam', accountIdentifier: '12345' }).success).toBe(false);
    expect(payoutMethodSchema.parse({ method: 'BANK_TRANSFER', accountHolder: 'Koné SARL', accountIdentifier: 'ci93 ci00 0101 0012 3456 7890 12', bankName: 'SGCI' }).accountIdentifier).toBe('CI93CI00010100123456789012');
    expect(payoutMethodSchema.safeParse({ method: 'BANK_TRANSFER', accountHolder: 'Koné SARL', accountIdentifier: 'CI93CI000101001234' }).success).toBe(false);
    expect(payoutMethodSchema.safeParse({ method: 'BANK_TRANSFER', accountHolder: 'Koné SARL', accountIdentifier: '!!!!!!!', bankName: 'SGCI' }).success).toBe(false);
  });
  it('montants FCFA entiers positifs ; compte source limité', () => {
    expect(payoutRequestSchema.parse({ amount: 25000, payoutMethodId: U }).amount).toBe('25000');
    for (const amount of ['0', '-5', '10.5', '01']) expect(payoutRequestSchema.safeParse({ amount, payoutMethodId: U }).success).toBe(false);
    expect(holdCreateSchema.safeParse({ orderItemId: U, amount: '500', reasonType: 'DISPUTE', reasonText: 'Litige ouvert' }).success).toBe(true);
    expect(payoutPaidSchema.safeParse({ operatorReference: 'OM-123', sourceAccount: '4100-REV-COMMISSION' }).success).toBe(false);
  });
});
