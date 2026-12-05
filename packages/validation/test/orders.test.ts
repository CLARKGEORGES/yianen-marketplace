import { addressSchema, checkoutSchema, couponCreateSchema, rateCardSchema } from '../src';

describe('commandes', () => {
  it('adresse', () => {
    expect(addressSchema.parse({ recipientName: 'Aya', phone: '0707123456', locationId: '4', street: 'Rue des jardins' }).phone).toBe('+2250707123456');
    expect(addressSchema.safeParse({ recipientName: 'Aya', phone: 'x', locationId: '4', street: 'Rue' }).success).toBe(false);
  });
  it('checkout', () => {
    const v = checkoutSchema.parse({ addressId: '01JDKZ7Q8M3V5X2N4P6R8T0W1Y', paymentMethod: 'WAVE', couponCode: ' bienvenue-10 ', expectedTotal: 15500 });
    expect(v).toMatchObject({ couponCode: 'BIENVENUE-10', expectedTotal: '15500' });
  });
  it('grille : tranches contiguës depuis 0 kg', () => {
    const base = { zoneCode: 'Z1', kind: 'CUSTOMER_PRICE', name: 'Abidjan 2027', validFrom: '2027-01-01' };
    expect(rateCardSchema.safeParse({ ...base, weightRanges: [{ minKg: 0, maxKg: 2, basePrice: 1000 }, { minKg: 2, maxKg: null, basePrice: 1500, pricePerExtraKg: 200 }] }).success).toBe(true);
    expect(rateCardSchema.safeParse({ ...base, weightRanges: [{ minKg: 0, maxKg: 2, basePrice: 1000 }, { minKg: 3, basePrice: 1500 }] }).success).toBe(false);
    expect(rateCardSchema.safeParse({ ...base, weightRanges: [{ minKg: 1, basePrice: 1000 }] }).success).toBe(false);
    expect(rateCardSchema.safeParse({ ...base, weightRanges: [{ minKg: 'x', basePrice: 1 }] }).success).toBe(false);
  });
  it('coupon', () => {
    const base = { code: 'promo', type: 'PERCENT', value: 10, startsAt: '2026-12-01', endsAt: '2026-12-31' };
    expect(couponCreateSchema.parse(base).code).toBe('PROMO');
    expect(couponCreateSchema.safeParse({ ...base, value: 150 }).success).toBe(false);
    expect(couponCreateSchema.safeParse({ ...base, endsAt: '2026-11-01' }).success).toBe(false);
  });
});
