import { z } from 'zod';

const ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Identifiant invalide');
const text = (min: number, max: number) => z.string().trim().min(min, `Au moins ${min} caractères`).max(max, `${max} caractères maximum`);
const positiveDecimal = (max: number, label: string) => z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(s) || Number(s) <= 0 || Number(s) > max) { ctx.addIssue({ code: 'custom', message: `${label} invalide` }); return z.NEVER; }
  return s;
});
const xofOrZero = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^(0|[1-9]\d{0,11})$/.test(s)) { ctx.addIssue({ code: 'custom', message: 'Montant FCFA entier attendu' }); return z.NEVER; }
  return s;
});
const lines = z.array(z.object({ orderItemId: ulid, quantity: z.number().int().min(1).max(999) })).min(1).max(100);

export const hubCreateSchema = z.object({ code: z.string().regex(/^[A-Z0-9-]{3,32}$/, 'Code en majuscules (3 à 32)'), name: text(3, 150), locationId: z.string().regex(/^\d{1,18}$/), address: text(5, 255) });

export const courierCreateSchema = z.object({
  userId: ulid, type: z.enum(['EMPLOYEE', 'FREELANCE', 'PARTNER']), vehicle: text(2, 60).optional(),
  zoneCodes: z.array(z.string().regex(/^[A-Z0-9_]{1,16}$/)).min(1).max(10),
});
export const courierStatusSchema = z.object({ status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']), reason: text(5, 300) });

export const pickupScheduleSchema = z.object({ windowStart: z.coerce.date(), windowEnd: z.coerce.date() }).superRefine((w, ctx) => {
  const h = (w.windowEnd.getTime() - w.windowStart.getTime()) / 3_600_000;
  if (h <= 0 || h > 12) ctx.addIssue({ code: 'custom', path: ['windowEnd'], message: 'Créneau de 12 h maximum, fin après le début' });
});

export const qcSchema = z.object({
  items: z.array(z.object({ orderItemId: ulid, status: z.enum(['PASSED', 'FAILED']), note: text(5, 500).optional() })).min(1).max(100),
}).superRefine((q, ctx) => q.items.forEach((i, n) => { if (i.status === 'FAILED' && !i.note) ctx.addIssue({ code: 'custom', path: ['items', n, 'note'], message: 'Motif obligatoire en cas de refus' }); }));

export const packSchema = z.object({
  hubCode: z.string().regex(/^[A-Z0-9-]{3,32}$/),
  /** Emballer sans attendre les autres vendeurs de la commande (consolidation abandonnée pour cet envoi). */
  partial: z.boolean().default(false),
  packages: z.array(z.object({
    weightKg: positiveDecimal(200, 'Poids'), lengthCm: positiveDecimal(300, 'Longueur'), widthCm: positiveDecimal(300, 'Largeur'), heightCm: positiveDecimal(300, 'Hauteur'), items: lines,
  })).min(1).max(20),
});

export const routeCreateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date AAAA-MM-JJ'), courierId: ulid, zoneCode: z.string().regex(/^[A-Z0-9_]{1,16}$/).optional(),
  stops: z.array(z.object({ kind: z.enum(['PICKUP', 'DELIVERY']), id: ulid })).min(1).max(60),
}).superRefine((r, ctx) => { if (new Set(r.stops.map((s) => s.id)).size !== r.stops.length) ctx.addIssue({ code: 'custom', path: ['stops'], message: 'Arrêt en double' }); });

export const pickupCollectSchema = z.object({ items: lines });
export const FAILURE_REASONS = ['CUSTOMER_ABSENT', 'CUSTOMER_UNREACHABLE', 'WRONG_ADDRESS', 'REFUSED', 'PAYMENT_UNAVAILABLE', 'SELLER_CLOSED', 'GOODS_NOT_READY', 'OTHER'] as const;
export const stopFailSchema = z.object({ reasonCode: z.enum(FAILURE_REASONS), note: text(3, 255).optional() })
  .refine((f) => f.reasonCode !== 'OTHER' || !!f.note, { path: ['note'], message: 'Précisez le motif' });

const coord = (min: number, max: number) => z.number().min(min).max(max);
export const deliverSchema = z.object({
  method: z.enum(['OTP', 'PHOTO']),
  otp: z.string().regex(/^\d{6}$/, 'Code à 6 chiffres').optional(),
  photoKey: z.string().max(500).optional(), recipientName: text(2, 150).optional(),
  cashCollected: xofOrZero.optional(),
  latitude: coord(-90, 90).optional(), longitude: coord(-180, 180).optional(),
}).superRefine((d, ctx) => {
  if (d.method === 'OTP' && !d.otp) ctx.addIssue({ code: 'custom', path: ['otp'], message: 'Code de livraison obligatoire' });
  if (d.method === 'PHOTO' && (!d.photoKey || !d.recipientName)) ctx.addIssue({ code: 'custom', path: ['photoKey'], message: 'Photo et nom du réceptionnaire obligatoires' });
  if ((d.latitude === undefined) !== (d.longitude === undefined)) ctx.addIssue({ code: 'custom', path: ['latitude'], message: 'Latitude et longitude vont ensemble' });
});
export const consentSchema = z.object({ geolocation: z.boolean() });

export const remitSchema = z.object({
  courierId: ulid, reference: text(3, 64),
  collections: z.array(z.object({ id: ulid, amountRemitted: xofOrZero })).min(1).max(200),
});
export const reconcileSchema = z.object({ collectionIds: z.array(ulid).min(1).max(200) });
export const discrepancySchema = z.object({ decision: z.enum(['RECOVERED', 'WRITE_OFF']), note: text(5, 500) });

export const shipmentCostSchema = z.object({
  costType: z.enum(['COURIER_FEE', 'FUEL', 'PARTNER_CARRIER', 'PACKAGING', 'OTHER']),
  amount: xofOrZero.refine((v) => v !== '0', 'Montant positif attendu'), supplier: text(2, 150).optional(),
});
