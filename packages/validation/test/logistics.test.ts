import { courierCreateSchema, deliverSchema, discrepancySchema, hubCreateSchema, packSchema, pickupScheduleSchema, qcSchema, remitSchema, routeCreateSchema, shipmentCostSchema, stopFailSchema } from '../src';

const U = '01HZX7Q8K2M3N4P5R6S7T8V9W0';
const V = '01HZX7Q8K2M3N4P5R6S7T8V9W1';
describe('logistique', () => {
  it('hub, livreur, créneau de collecte', () => {
    expect(hubCreateSchema.safeParse({ code: 'HUB-ABJ', name: 'Hub Abidjan', locationId: '12', address: 'Zone 4, rue du Canal' }).success).toBe(true);
    expect(hubCreateSchema.safeParse({ code: 'hub', name: 'Hub', locationId: '12', address: 'Zone 4' }).success).toBe(false);
    expect(courierCreateSchema.safeParse({ userId: U, type: 'FREELANCE', zoneCodes: [] }).success).toBe(false);
    expect(pickupScheduleSchema.safeParse({ windowStart: '2026-12-03T08:00:00Z', windowEnd: '2026-12-03T12:00:00Z' }).success).toBe(true);
    expect(pickupScheduleSchema.safeParse({ windowStart: '2026-12-03T08:00:00Z', windowEnd: '2026-12-03T07:00:00Z' }).success).toBe(false);
    expect(pickupScheduleSchema.safeParse({ windowStart: '2026-12-03T08:00:00Z', windowEnd: '2026-12-04T08:00:00Z' }).success).toBe(false);
  });
  it('contrôle qualité : motif exigé en cas de refus', () => {
    expect(qcSchema.safeParse({ items: [{ orderItemId: U, status: 'FAILED' }] }).success).toBe(false);
    expect(qcSchema.safeParse({ items: [{ orderItemId: U, status: 'FAILED', note: 'Emballage percé' }, { orderItemId: V, status: 'PASSED' }] }).success).toBe(true);
  });
  it('emballage : dimensions et poids positifs bornés', () => {
    const pkg = { weightKg: '1.2', lengthCm: 30, widthCm: 20, heightCm: 10, items: [{ orderItemId: U, quantity: 2 }] };
    expect(packSchema.parse({ hubCode: 'HUB-ABJ', packages: [pkg] }).partial).toBe(false);
    expect(packSchema.safeParse({ hubCode: 'HUB-ABJ', packages: [{ ...pkg, weightKg: 0 }] }).success).toBe(false);
    expect(packSchema.safeParse({ hubCode: 'HUB-ABJ', packages: [{ ...pkg, lengthCm: 400 }] }).success).toBe(false);
  });
  it('tournée : arrêts uniques', () => {
    expect(routeCreateSchema.safeParse({ date: '2026-12-03', courierId: U, stops: [{ kind: 'DELIVERY', id: V }] }).success).toBe(true);
    expect(routeCreateSchema.safeParse({ date: '2026-12-03', courierId: U, stops: [{ kind: 'DELIVERY', id: V }, { kind: 'PICKUP', id: V }] }).success).toBe(false);
  });
  it('livraison : code ou photo + nom ; coordonnées ensemble ; échec motivé', () => {
    expect(deliverSchema.safeParse({ method: 'OTP' }).success).toBe(false);
    expect(deliverSchema.safeParse({ method: 'OTP', otp: '123456', cashCollected: 25500 }).success).toBe(true);
    expect(deliverSchema.safeParse({ method: 'PHOTO', photoKey: 'proofs/x' }).success).toBe(false);
    expect(deliverSchema.safeParse({ method: 'PHOTO', photoKey: 'proofs/x', recipientName: 'Awa' }).success).toBe(true);
    expect(deliverSchema.safeParse({ method: 'OTP', otp: '123456', latitude: 5.3 }).success).toBe(false);
    expect(deliverSchema.safeParse({ method: 'OTP', otp: '123456', cashCollected: '10.5' }).success).toBe(false);
    expect(stopFailSchema.safeParse({ reasonCode: 'OTHER' }).success).toBe(false);
    expect(stopFailSchema.safeParse({ reasonCode: 'CUSTOMER_ABSENT' }).success).toBe(true);
  });
  it('caisse et coûts', () => {
    expect(remitSchema.safeParse({ courierId: U, reference: 'REM-01', collections: [{ id: V, amountRemitted: 0 }] }).success).toBe(true);
    expect(discrepancySchema.safeParse({ decision: 'WRITE_OFF', note: 'x' }).success).toBe(false);
    expect(shipmentCostSchema.safeParse({ costType: 'FUEL', amount: '0' }).success).toBe(false);
    expect(shipmentCostSchema.safeParse({ costType: 'FUEL', amount: 1500 }).success).toBe(true);
  });
});
