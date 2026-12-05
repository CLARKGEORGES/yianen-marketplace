import { z } from 'zod';
import { parseCiPhone } from '@yianen/utils';

const text = (min: number, max: number) => z.string().trim().min(min, `Au moins ${min} caractères`).max(max, `${max} caractères maximum`);
const idString = z.string().regex(/^\d{1,18}$/, 'Identifiant invalide');
const ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Identifiant invalide');
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lettres minuscules, chiffres et tirets').max(150);
const phone = z.string().transform((v, ctx) => {
  const p = parseCiPhone(v);
  if (!p) { ctx.addIssue({ code: 'custom', message: 'Numéro ivoirien invalide' }); return z.NEVER; }
  return p.e164;
});
/** Montant FCFA : chaîne ou nombre, entier positif (le FCFA n'a pas de centimes en usage courant). */
const xof = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^\d{1,12}(\.0{1,2})?$/.test(s)) { ctx.addIssue({ code: 'custom', message: 'Montant FCFA entier positif attendu' }); return z.NEVER; }
  return s.split('.')[0]!;
});
const decimal = (max: number) => z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(s) || !(Number(s) > 0) || Number(s) > max) { ctx.addIssue({ code: 'custom', message: `Valeur positive attendue (max ${max})` }); return z.NEVER; }
  return s;
});

// ------------------------------------------------------------- Vendeurs
export const DOCUMENT_TYPES = ['ID_CARD', 'PASSPORT', 'PROOF_OF_ADDRESS', 'RCCM', 'TAX_ID_CERT', 'MANAGER_ID', 'BANK_RIB', 'OTHER'] as const;

export const sellerApplicationSchema = z
  .object({
    type: z.enum(['INDIVIDUAL', 'COMPANY']),
    legalName: text(2, 200),
    tradeName: text(2, 200).optional(),
    rccm: text(5, 60).optional(),
    taxId: text(5, 60).optional(),
    store: z.object({ name: text(3, 150), description: text(0, 2000).optional(), email: z.email().optional(), phone: phone.optional() }),
    pickup: z.object({ locationId: idString, street: text(3, 255), landmark: text(0, 255).optional(), recipientName: text(2, 150), phone }),
  })
  .refine((v) => v.type === 'INDIVIDUAL' || v.rccm, { message: 'RCCM obligatoire pour une entreprise', path: ['rccm'] });

export const documentRequestSchema = z.object({ documentType: z.enum(DOCUMENT_TYPES) });
export const documentReviewSchema = z.object({ decision: z.enum(['ACCEPTED', 'REJECTED']), note: text(0, 500).optional() })
  .refine((v) => v.decision === 'ACCEPTED' || (v.note && v.note.length >= 10), { message: 'Motif obligatoire (10 caractères minimum)', path: ['note'] });
export const sellerTransitionSchema = z.object({
  action: z.enum(['APPROVE', 'REQUEST_COMPLETION', 'REJECT', 'SUSPEND', 'REACTIVATE', 'CLOSE']),
  reason: text(0, 1000).optional(),
});
export const storeUpdateSchema = z.object({
  name: text(3, 150).optional(), description: text(0, 2000).optional(), email: z.email().optional(), phone: phone.optional(),
  logoKey: z.string().max(500).optional(), bannerKey: z.string().max(500).optional(), vacationMode: z.boolean().optional(),
}).strict();
export const uploadRequestSchema = z.object({ purpose: z.enum(['PRODUCT_IMAGE', 'STORE_LOGO', 'STORE_BANNER']) });

// ------------------------------------------------------------- Catalogue
export const categoryCreateSchema = z.object({
  name: text(2, 150), slug: slug.optional(), parentId: idString.nullable().optional(), position: z.number().int().min(0).max(10_000).optional(),
  isActive: z.boolean().optional(), requiresReviewOnEdit: z.boolean().optional(), seoTitle: text(0, 200).optional(), seoDescription: text(0, 320).optional(),
});
export const categoryUpdateSchema = categoryCreateSchema.partial();
export const brandCreateSchema = z.object({ name: text(2, 150), slug: slug.optional(), isActive: z.boolean().optional() });

export const variantInputSchema = z.object({
  id: ulid.optional(),
  sku: z.string().trim().regex(/^[A-Za-z0-9._-]{1,80}$/, 'SKU : lettres, chiffres, . _ -'),
  optionValues: z.record(z.string().max(40), z.string().max(80)).optional(),
  price: xof,
  compareAtPrice: xof.nullable().optional(),
  weightKg: decimal(1000), lengthCm: decimal(500), widthCm: decimal(500), heightCm: decimal(500),
  isFragile: z.boolean().optional(), isOversize: z.boolean().optional(), barcode: z.string().max(64).optional(), isActive: z.boolean().default(true),
}).refine((v) => !v.compareAtPrice || BigInt(v.compareAtPrice) > BigInt(v.price), { message: 'Le prix barré doit être supérieur au prix', path: ['compareAtPrice'] });

export const productInputSchema = z.object({
  title: text(5, 250),
  description: z.string().max(20_000).optional(),
  categoryId: idString,
  brandId: idString.nullable().optional(),
  attributes: z.array(z.object({ code: z.string().regex(/^[a-z_]{2,64}$/), value: text(1, 191) })).max(50).default([]),
  images: z.array(z.object({ key: z.string().max(500), alt: text(0, 250).optional() })).max(10).default([]),
  variants: z.array(variantInputSchema).min(1).max(50),
}).refine((p) => new Set(p.variants.map((v) => v.sku.toLowerCase())).size === p.variants.length, { message: 'SKU en double', path: ['variants'] });

export const moderationRejectSchema = z.object({ reason: text(10, 1000) });
export const stockUpdateSchema = z.object({ onHand: z.number().int().min(0).max(1_000_000), reason: text(3, 255) });

export const productSearchQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: idString.optional(),
  brand: z.union([z.string(), z.array(z.string())]).optional().transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : v.split(',')).filter(Boolean).slice(0, 20))),
  store: slug.optional(),
  priceMin: z.coerce.number().int().min(0).optional(),
  priceMax: z.coerce.number().int().min(0).optional(),
  rating: z.coerce.number().min(1).max(5).optional(),
  inStock: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  onSale: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'newest', 'rating', 'best_sellers']).default('relevance'),
  page: z.coerce.number().int().min(1).max(250).default(1),
  perPage: z.coerce.number().int().min(1).max(60).default(24),
});
