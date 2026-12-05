import { z } from 'zod';
import { parseCiPhone } from '@yianen/utils';

/** Politique de mot de passe : 10 à 128 caractères, au moins une lettre et un chiffre. */
export const passwordSchema = z
  .string()
  .min(10, 'Au moins 10 caractères')
  .max(128, '128 caractères maximum')
  .refine((p) => /\p{L}/u.test(p) && /\d/.test(p), 'Doit contenir au moins une lettre et un chiffre');

export type Identifier = { kind: 'email'; value: string } | { kind: 'phone'; value: string };

/** E-mail ou téléphone ivoirien, normalisé (minuscules / E.164). */
export const identifierSchema = z
  .string()
  .trim()
  .min(3)
  .max(191)
  .transform((raw, ctx): Identifier => {
    if (raw.includes('@')) {
      const email = raw.toLowerCase();
      if (!z.email().safeParse(email).success) {
        ctx.addIssue({ code: 'custom', message: 'Adresse e-mail invalide' });
        return z.NEVER;
      }
      return { kind: 'email', value: email };
    }
    const phone = parseCiPhone(raw);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'E-mail ou numéro ivoirien invalide' });
      return z.NEVER;
    }
    return { kind: 'phone', value: phone.e164 };
  });

const name = z.string().trim().min(1, 'Obligatoire').max(100);

export const registerSchema = z
  .object({
    firstName: name,
    lastName: name,
    email: z.string().trim().toLowerCase().pipe(z.email('Adresse e-mail invalide')).optional(),
    phone: z
      .string()
      .optional()
      .transform((v, ctx) => {
        if (v === undefined || v.trim() === '') return undefined;
        const p = parseCiPhone(v);
        if (!p) {
          ctx.addIssue({ code: 'custom', message: 'Numéro ivoirien invalide' });
          return z.NEVER;
        }
        return p.e164;
      }),
    password: passwordSchema,
  })
  .refine((v) => v.email || v.phone, { message: 'E-mail ou téléphone obligatoire', path: ['email'] });

export const loginSchema = z.object({ identifier: identifierSchema, password: z.string().min(1).max(128) });

export const otpCodeSchema = z.string().regex(/^\d{6}$/, 'Code à 6 chiffres');

export const requestOtpSchema = z.object({ identifier: identifierSchema, purpose: z.enum(['VERIFY', 'PASSWORD_RESET']) });
export const verifyIdentifierSchema = z.object({ identifier: identifierSchema, code: otpCodeSchema });
export const resetPasswordSchema = z.object({ identifier: identifierSchema, code: otpCodeSchema, newPassword: passwordSchema });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });
export const updateProfileSchema = z.object({ firstName: name.optional(), lastName: name.optional() }).strict();

export const grantRoleSchema = z.object({ roleCode: z.string().regex(/^[A-Z_]{3,64}$/), sellerPublicId: z.string().length(26).optional() });
