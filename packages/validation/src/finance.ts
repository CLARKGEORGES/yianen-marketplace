import { z } from 'zod';
import { parseCiPhone } from '@yianen/utils';

const ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Identifiant invalide');
const text = (min: number, max: number) => z.string().trim().min(min, `Au moins ${min} caractères`).max(max, `${max} caractères maximum`);
/** Montant FCFA entier strictement positif. */
const xof = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^[1-9]\d{0,11}$/.test(s)) { ctx.addIssue({ code: 'custom', message: 'Montant FCFA entier positif attendu' }); return z.NEVER; }
  return s;
});

export const commissionRuleSchema = z.object({
  ruleType: z.enum(['PRODUCT', 'SELLER_CATEGORY', 'CATEGORY', 'DEFAULT']),
  productId: ulid.optional(), sellerId: ulid.optional(), categoryId: z.string().regex(/^\d{1,18}$/).optional(),
  ratePercent: z.union([z.string(), z.number()]).transform((v, ctx) => {
    const s = String(v).trim();
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(s) || Number(s) > 100) { ctx.addIssue({ code: 'custom', message: 'Taux entre 0 et 100 (4 décimales max)' }); return z.NEVER; }
    return s;
  }),
  validFrom: z.coerce.date(), validTo: z.coerce.date().optional(),
  supersedes: ulid.optional(), note: text(3, 500),
}).superRefine((r, ctx) => {
  const need: Record<string, ('productId' | 'sellerId' | 'categoryId')[]> = { PRODUCT: ['productId'], SELLER_CATEGORY: ['sellerId', 'categoryId'], CATEGORY: ['categoryId'], DEFAULT: [] };
  for (const f of ['productId', 'sellerId', 'categoryId'] as const) {
    const required = need[r.ruleType]!.includes(f);
    if (required && !r[f]) ctx.addIssue({ code: 'custom', path: [f], message: 'Obligatoire pour ce type de règle' });
    if (!required && r[f]) ctx.addIssue({ code: 'custom', path: [f], message: 'Non applicable à ce type de règle' });
  }
  if (r.validTo && r.validTo <= r.validFrom) ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'La fin doit suivre le début' });
});

export const reasonSchema = z.object({ reason: text(5, 500) });

export const holdCreateSchema = z.object({
  orderItemId: ulid, amount: xof, reasonType: z.enum(['DISPUTE', 'RETURN', 'FRAUD', 'UNRECONCILED', 'OTHER']), reasonText: text(5, 1000),
});

export const PAYOUT_METHOD_TYPES = ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'BANK_TRANSFER'] as const;
export const payoutMethodSchema = z.object({
  method: z.enum(PAYOUT_METHOD_TYPES), accountHolder: text(3, 200), accountIdentifier: z.string().trim().min(5).max(64), bankName: text(2, 120).optional(),
}).transform((m, ctx) => {
  if (m.method === 'BANK_TRANSFER') {
    const rib = m.accountIdentifier.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{10,34}$/.test(rib)) { ctx.addIssue({ code: 'custom', path: ['accountIdentifier'], message: 'RIB / IBAN invalide' }); return z.NEVER; }
    if (!m.bankName) { ctx.addIssue({ code: 'custom', path: ['bankName'], message: 'Banque obligatoire' }); return z.NEVER; }
    return { ...m, accountIdentifier: rib };
  }
  const p = parseCiPhone(m.accountIdentifier);
  if (!p) { ctx.addIssue({ code: 'custom', path: ['accountIdentifier'], message: 'Numéro Mobile Money ivoirien invalide' }); return z.NEVER; }
  return { ...m, accountIdentifier: p.e164, bankName: undefined };
});

export const payoutRequestSchema = z.object({ amount: xof, payoutMethodId: ulid });
export const payoutPaidSchema = z.object({
  operatorReference: text(3, 128), sourceAccount: z.enum(['1300-BANK', '1100-PSP-CINETPAY', '1100-PSP-PAYDUNYA']),
});
