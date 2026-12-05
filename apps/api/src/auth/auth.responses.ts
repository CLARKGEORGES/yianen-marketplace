import { z } from 'zod';

export const publicUserSchema = z.object({
  publicId: z.string(), firstName: z.string().nullable(), lastName: z.string().nullable(), email: z.string().nullable(), phone: z.string().nullable(),
  emailVerified: z.boolean(), phoneVerified: z.boolean(), roles: z.array(z.string()), permissions: z.array(z.string()), sellerIds: z.array(z.string()),
});
export const tokenResponseSchema = z.object({
  accessToken: z.string(), expiresIn: z.number().int().describe('Durée de validité en secondes'), user: publicUserSchema.optional(),
});
export const acceptedSchema = z.object({ status: z.literal('accepted'), message: z.string() });
export const okSchema = z.object({ status: z.literal('ok') });
export const sessionSchema = z.object({
  publicId: z.string(), ip: z.string().nullable(), userAgent: z.string().nullable(), createdAt: z.string(), lastSeenAt: z.string(), current: z.boolean(),
});
