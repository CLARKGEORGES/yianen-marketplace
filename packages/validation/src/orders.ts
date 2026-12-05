import { z } from 'zod';
import { parseCiPhone } from '@yianen/utils';

const ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Identifiant invalide');
const text = (min: number, max: number) => z.string().trim().min(min, `Au moins ${min} caractères`).max(max, `${max} caractères maximum`);
const phone = z.string().transform((v, ctx) => {
  const p = parseCiPhone(v);
  if (!p) { ctx.addIssue({ code: 'custom', message: 'Numéro ivoirien invalide' }); return z.NEVER; }
  return p.e164;
});
const amount = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^\d{1,12}(\.\d{1,4})?$/.test(s)) { ctx.addIssue({ code: 'custom', message: 'Valeur positive attendue' }); return z.NEVER; }
  return s;
});

export const addressSchema = z.object({
  label: text(0, 60).optional(), recipientName: text(2, 150), phone, locationId: z.string().regex(/^\d{1,18}$/),
  street: text(3, 255), landmark: text(0, 255).optional(), isDefault: z.boolean().optional(),
  latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional(),
});

export const cartAddSchema = z.object({ variantId: ulid, quantity: z.number().int().min(1).max(99) });
export const cartQuantitySchema = z.object({ quantity: z.number().int().min(1).max(99) });

export const PAYMENT_METHODS = ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'CARD', 'CASH_ON_DELIVERY'] as const;
/** Récapitulatif : le moyen de paiement est facultatif (la disponibilité du paiement à la livraison est toujours renvoyée). */
export const checkoutPreviewSchema = z.object({
  addressId: ulid, paymentMethod: z.enum(PAYMENT_METHODS).optional(), couponCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/).optional(),
});
export const checkoutSchema = checkoutPreviewSchema.extend({
  paymentMethod: z.enum(PAYMENT_METHODS),
  /** Total affiché au client : si le total recalculé diffère, la commande est refusée (409 PRICE_CHANGED). */
  expectedTotal: z.union([z.string(), z.number()]).transform((v) => String(v)),
});

export const weightRangeSchema = z.object({ minKg: amount, maxKg: amount.nullable().optional(), basePrice: amount, pricePerExtraKg: amount.optional() });
export const surchargeSchema = z.object({
  code: z.string().regex(/^[A-Z_]{2,40}$/), label: text(2, 150), lineType: z.enum(['PICKUP', 'PREPARATION', 'TRANSPORT', 'SURCHARGE']),
  calcType: z.enum(['FIXED', 'PERCENT', 'PER_KG', 'PER_PARCEL']), value: amount,
  appliesWhen: z.object({ perSeller: z.boolean().optional(), fragile: z.boolean().optional(), oversize: z.boolean().optional() }).optional(),
});
export const rateCardSchema = z.object({
  zoneCode: z.string().regex(/^[A-Z0-9_]{1,16}$/), kind: z.enum(['CUSTOMER_PRICE', 'INTERNAL_COST']), name: text(3, 150),
  validFrom: z.coerce.date(), weightRanges: z.array(weightRangeSchema).min(1).max(50), surcharges: z.array(surchargeSchema).max(30).default([]),
}).refine((c) => {
  const r = [...c.weightRanges].sort((a, b) => Number(a.minKg) - Number(b.minKg));
  return r.every((x, i) => (i === r.length - 1 ? true : x.maxKg != null && Number(x.maxKg) === Number(r[i + 1]!.minKg))) && Number(r[0]!.minKg) === 0;
}, { message: 'Les tranches doivent commencer à 0 kg et se suivre sans trou ni chevauchement', path: ['weightRanges'] });

export const couponCreateSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/), type: z.enum(['PERCENT', 'FIXED']), value: amount,
  minOrderAmount: amount.optional(), maxDiscount: amount.optional(), usageLimit: z.number().int().min(1).optional(),
  perUserLimit: z.number().int().min(1).max(100).default(1), startsAt: z.coerce.date(), endsAt: z.coerce.date(),
}).refine((c) => c.endsAt > c.startsAt, { message: 'La fin doit suivre le début', path: ['endsAt'] })
  .refine((c) => c.type !== 'PERCENT' || Number(c.value) <= 100, { message: 'Pourcentage ≤ 100', path: ['value'] });

export const subOrderActionSchema = z.object({ action: z.enum(['accept', 'reject', 'preparing', 'ready']), reason: text(0, 500).optional() });
export const cancelSchema = z.object({ reason: text(5, 500) });

export const DISPUTE_REASONS = ['NOT_AS_DESCRIBED', 'DAMAGED', 'MISSING_ITEMS', 'WRONG_ITEM', 'COUNTERFEIT', 'OTHER'] as const;
export const disputeOpenSchema = z.object({ subOrderId: ulid, reason: z.enum(DISPUTE_REASONS), description: text(20, 2000) });
export const disputeMessageSchema = z.object({ body: text(2, 2000) });
export const disputeDecisionSchema = z.object({ outcome: z.enum(['CUSTOMER', 'SELLER']), resolution: text(10, 2000) });
