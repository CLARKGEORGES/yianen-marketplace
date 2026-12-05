import { apiEnvSchema, ciPhoneSchema, emailSchema, parseEnv, paginationSchema, ulidSchema, workerEnvSchema, xofAmountSchema } from '../src';

const baseEnv = {
  DATABASE_URL: 'mysql://u:p@localhost:3306/yianen', REDIS_URL: 'redis://localhost:6379',
  MEILISEARCH_HOST: 'http://localhost:7700', MEILISEARCH_API_KEY: 'x'.repeat(16), JWT_ACCESS_SECRET: 's'.repeat(32), OTP_PEPPER: 'p'.repeat(32), PAYOUT_DATA_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('schémas', () => {
  it('montants FCFA en chaîne', () => {
    expect(xofAmountSchema.safeParse('12500').success).toBe(true);
    expect(xofAmountSchema.safeParse('12500.50').success).toBe(true);
    expect(xofAmountSchema.safeParse('12500.505').success).toBe(false);
    expect(xofAmountSchema.safeParse(12500).success).toBe(false);
  });
  it('téléphone ivoirien → E.164', () => {
    expect(ciPhoneSchema.parse('07 07 12 34 56')).toBe('+2250707123456');
    expect(ciPhoneSchema.safeParse('123').success).toBe(false);
  });
  it('email normalisé', () => {
    expect(emailSchema.parse('  Flix@Example.CI ')).toBe('flix@example.ci');
    expect(emailSchema.safeParse('pas-un-email').success).toBe(false);
  });
  it('ULID et pagination', () => {
    expect(ulidSchema.safeParse('01JDKZ7Q8M3V5X2N4P6R8T0W1Y').success).toBe(true);
    expect(ulidSchema.safeParse('01JDKZ7Q8M3V5X2N4P6R8T0W1I').success).toBe(false);
    expect(paginationSchema.parse({})).toEqual({ limit: 20 });
    expect(paginationSchema.safeParse({ limit: '500' }).success).toBe(false);
  });
});

describe('environnement', () => {
  it('applique les valeurs par défaut', () => {
    const env = parseEnv(apiEnvSchema, { ...baseEnv, CORS_ORIGINS: 'http://a.ci, http://b.ci', SWAGGER_ENABLED: 'true' });
    expect(env.API_PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://a.ci', 'http://b.ci']);
    expect(env.SWAGGER_ENABLED).toBe(true);
    expect(parseEnv(workerEnvSchema, baseEnv).OUTBOX_BATCH_SIZE).toBe(100);
  });
  it('liste toutes les erreurs', () => {
    expect(() => parseEnv(apiEnvSchema, { DATABASE_URL: 'postgres://x' })).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });
  it('erreur à la racine', () => {
    expect(() => parseEnv(apiEnvSchema, undefined as unknown as Record<string, string>)).toThrow(/\(racine\)/);
  });
});

describe('clé de chiffrement des reversements', () => {
  it('32 octets en base64 exigés', () => {
    expect(() => parseEnv(apiEnvSchema, { ...baseEnv, PAYOUT_DATA_KEY: Buffer.alloc(16).toString('base64') })).toThrow('PAYOUT_DATA_KEY');
    expect(parseEnv(apiEnvSchema, baseEnv).PAYOUT_DATA_KEY).toBe(baseEnv.PAYOUT_DATA_KEY);
  });
});
