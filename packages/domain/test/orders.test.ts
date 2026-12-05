import { couponDiscount, deriveOrderStatus, nextSubOrderStatus, orderTotal } from '../src';

describe('sous-commandes', () => {
  it('cycle vendeur', () => {
    expect(nextSubOrderStatus('AWAITING_PAYMENT', 'CONFIRM')).toBe('PENDING_SELLER');
    expect(nextSubOrderStatus('PENDING_SELLER', 'ACCEPT')).toBe('ACCEPTED');
    expect(nextSubOrderStatus('ACCEPTED', 'START_PREPARING')).toBe('PREPARING');
    expect(nextSubOrderStatus('PREPARING', 'READY_FOR_PICKUP')).toBe('READY_FOR_PICKUP');
    expect(nextSubOrderStatus('ACCEPTED', 'READY_FOR_PICKUP')).toBe('READY_FOR_PICKUP');
    expect(nextSubOrderStatus('PENDING_SELLER', 'REJECT', 'Rupture chez le fournisseur')).toBe('REJECTED_BY_SELLER');
    expect(nextSubOrderStatus('PREPARING', 'CANCEL', 'Annulation client')).toBe('CANCELLED');
  });
  it('interdits et motif', () => {
    expect(() => nextSubOrderStatus('PICKED_UP', 'CANCEL', 'trop tard')).toThrow(/impossible/);
    expect(() => nextSubOrderStatus('AWAITING_PAYMENT', 'ACCEPT')).toThrow(/impossible/);
    expect(() => nextSubOrderStatus('PENDING_SELLER', 'REJECT')).toThrow(expect.objectContaining({ code: 'REASON_REQUIRED' }));
    expect(() => nextSubOrderStatus('PENDING_SELLER', 'CANCEL', ' ')).toThrow(/motif/);
  });
  it('statut agrégé de la commande', () => {
    expect(deriveOrderStatus(['PENDING_SELLER', 'ACCEPTED'])).toBe('PROCESSING');
    expect(deriveOrderStatus(['DELIVERED', 'OUT_FOR_DELIVERY'])).toBe('PARTIALLY_DELIVERED');
    expect(deriveOrderStatus(['DELIVERED', 'CANCELLED', 'CLOSED'])).toBe('COMPLETED');
    expect(deriveOrderStatus(['CANCELLED', 'REJECTED_BY_SELLER'])).toBe('CANCELLED');
    expect(() => deriveOrderStatus([])).toThrow();
  });
});

describe('coupons et totaux', () => {
  it('pourcentage arrondi à l’unité inférieure, plafonné', () => {
    expect(couponDiscount({ type: 'PERCENT', value: 10 }, 33335).toString()).toBe('3333');
    expect(couponDiscount({ type: 'PERCENT', value: 50, maxDiscount: 5000 }, 40000).toString()).toBe('5000');
    expect(couponDiscount({ type: 'FIXED', value: 2000 }, 1500).toString()).toBe('1500');
    expect(couponDiscount({ type: 'FIXED', value: '2000.9', minOrderAmount: 10000 }, 12000).toString()).toBe('2000');
  });
  it('minimum de commande et configuration invalide', () => {
    expect(() => couponDiscount({ type: 'FIXED', value: 1000, minOrderAmount: 20000 }, 15000)).toThrow(expect.objectContaining({ code: 'COUPON_MIN_NOT_REACHED' }));
    expect(() => couponDiscount({ type: 'PERCENT', value: 120 }, 15000)).toThrow(/mal configuré/);
    expect(() => couponDiscount({ type: 'FIXED', value: 0 }, 15000)).toThrow(/mal configuré/);
  });
  it('total commande', () => {
    expect(orderTotal(30000, 3000, 1500).toString()).toBe('28500');
    expect(() => orderTotal(1000, 2000, 0)).toThrow(/incohérente/);
    expect(() => orderTotal(1000, -1, 0)).toThrow(/incohérente/);
  });
});
