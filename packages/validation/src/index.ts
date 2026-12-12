import { z } from 'zod';
import { parseCiPhone } from '@yianen/utils';

/** Montant FCFA transmis en chaîne décimale (jamais de float JSON) : "12500" ou "12500.00". */
export const xofAmountSchema = z
  .string()
  .regex(/^-?\d{1,13}(\.\d{1,2})?$/, 'Montant invalide (ex. "12500" ou "12500.00")');

/** Téléphone ivoirien normalisé en E.164 (+225XXXXXXXXXX). */
export const ciPhoneSchema = z.string().transform((value, ctx) => {
  const parsed = parseCiPhone(value);
  if (!parsed) {
    ctx.addIssue({ code: 'custom', message: 'Numéro ivoirien invalide (10 chiffres : 01, 05, 07…)' });
    return z.NEVER;
  }
  return parsed.e164;
});

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Adresse e-mail invalide'));

export const ulidSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Identifiant invalide');

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});

const boolFromEnv = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Variables communes API + worker. Le démarrage échoue si l'une est absente ou invalide. */
export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  APP_ENV: z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION']).default('DEVELOPMENT'),
  DATABASE_URL: z.string().startsWith('mysql://'),
  REDIS_URL: z.string().startsWith('redis'),
  MEILISEARCH_HOST: z.url(),
  MEILISEARCH_API_KEY: z.string().min(16),
  MEILISEARCH_PRODUCTS_INDEX: z.string().regex(/^[a-z0-9_]+$/).default('products'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export const apiEnvSchema = serverEnvSchema
  .extend({
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CORS_ORIGINS: z.string().default('').transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
    SWAGGER_ENABLED: boolFromEnv.default(false),
    TRUST_PROXY: boolFromEnv.default(false),
    // --- Authentification (secrets : AWS Secrets Manager hors DEVELOPMENT)
    JWT_ACCESS_SECRET: z.string().min(32, 'Au moins 32 caractères aléatoires'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    OTP_PEPPER: z.string().min(32, 'Au moins 32 caractères aléatoires'),
    /** log : code affiché dans les journaux (DEVELOPMENT/test uniquement). Fournisseurs SMS/e-mail : Phase 13. */
    OTP_DELIVERY: z.enum(['log', 'disabled']).default('disabled'),
    COOKIE_SECURE: boolFromEnv.default(true),
    COOKIE_DOMAIN: z.string().optional(),
    LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(20).default(5),
    LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    // --- Stockage compatible S3 (MinIO en DEVELOPMENT, S3 + CloudFront en production ; IAM via rôle de tâche ECS)
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default('eu-west-3'),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: boolFromEnv.default(false),
    S3_BUCKET_PUBLIC: z.string().min(3).default('yianen-public'),
    S3_BUCKET_PRIVATE: z.string().min(3).default('yianen-private'),
    PUBLIC_ASSETS_BASE_URL: z.url().default('http://localhost:9000/yianen-public'),
    // --- Stockage : « s3 » (S3/MinIO) ou « local » (disque du serveur, hébergement Windows sans S3)
    STORAGE_DRIVER: z.enum(['s3', 'local']).default('s3'),
    /** Dossier racine du stockage local : sous-dossiers public\ (servi par IIS sous /media) et private\ (lu par l'API seule). */
    STORAGE_LOCAL_DIR: z.string().optional(),
    /** Clé HMAC des liens d'envoi et de consultation du stockage local (32 caractères minimum). */
    STORAGE_SIGNING_KEY: z.string().min(32, 'Au moins 32 caractères aléatoires').optional(),
    /** Adresse publique de l'API, pour construire ces liens (ex. https://api.yianen.ci). */
    PUBLIC_API_URL: z.url().optional(),
    // --- Antivirus des documents (clamd) — obligatoire hors DEVELOPMENT
    CLAMAV_HOST: z.string().optional(),
    CLAMAV_PORT: z.coerce.number().int().default(3310),
    // --- Chiffrement applicatif des coordonnées de reversement (AES-256-GCM) : clé de 32 octets en base64
    PAYOUT_DATA_KEY: z.string().regex(/^[A-Za-z0-9+/]{43}=$/, 'Clé de 32 octets encodée en base64 attendue'),
  })
  .superRefine((env, ctx) => {
    if (env.OTP_DELIVERY === 'log' && env.APP_ENV !== 'DEVELOPMENT') {
      ctx.addIssue({ code: 'custom', path: ['OTP_DELIVERY'], message: 'Le mode « log » est interdit hors DEVELOPMENT' });
    }
    if (!env.CLAMAV_HOST && env.APP_ENV !== 'DEVELOPMENT') {
      ctx.addIssue({ code: 'custom', path: ['CLAMAV_HOST'], message: 'Antivirus obligatoire hors DEVELOPMENT' });
    }
    if (env.STORAGE_DRIVER === 'local') {
      for (const k of ['STORAGE_LOCAL_DIR', 'STORAGE_SIGNING_KEY', 'PUBLIC_API_URL'] as const) {
        if (!env[k]) ctx.addIssue({ code: 'custom', path: [k], message: 'Obligatoire avec STORAGE_DRIVER=local' });
      }
    }
    if (!env.COOKIE_SECURE && env.APP_ENV === 'PRODUCTION') {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'Cookies sécurisés obligatoires en PRODUCTION' });
    }
  });

export const workerEnvSchema = serverEnvSchema.extend({
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(1000),
  OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
  /** Fréquence des tâches de maintenance des commandes (expiration, délais vendeurs). */
  ORDERS_MAINTENANCE_INTERVAL_MS: z.coerce.number().int().min(1000).default(60_000),
  /** Passage des fonds échus en « disponible » (règle des 48 h). */
  PAYOUT_ELIGIBILITY_INTERVAL_MS: z.coerce.number().int().min(1000).default(900_000),
  /** Contrôle portefeuilles = grand livre. */
  WALLET_CHECK_INTERVAL_MS: z.coerce.number().int().min(60_000).default(86_400_000),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

/** Valide l'environnement et renvoie un message lisible listant toutes les erreurs. */
export function parseEnv<S extends z.ZodType>(schema: S, env: Record<string, string | undefined>): z.infer<S> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || '(racine)'} : ${i.message}`);
    throw new Error(`Configuration invalide :\n${lines.join('\n')}`);
  }
  return result.data;
}

export * from './auth';
export * from './catalog';
export * from './orders';
export * from './finance';
export * from './logistics';
