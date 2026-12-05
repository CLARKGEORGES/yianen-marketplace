import { apiEnvSchema, identifierSchema, loginSchema, parseEnv, passwordSchema, registerSchema, resetPasswordSchema } from '../src';

describe('schémas d’authentification', () => {
  it('identifiant : e-mail ou téléphone normalisé', () => {
    expect(identifierSchema.parse(' Aya@Exemple.CI ')).toEqual({ kind: 'email', value: 'aya@exemple.ci' });
    expect(identifierSchema.parse('07 07 12 34 56')).toEqual({ kind: 'phone', value: '+2250707123456' });
    expect(identifierSchema.safeParse('aya@').success).toBe(false);
    expect(identifierSchema.safeParse('123456').success).toBe(false);
  });
  it('politique de mot de passe', () => {
    expect(passwordSchema.safeParse('court1').success).toBe(false);
    expect(passwordSchema.safeParse('seulementdeslettres').success).toBe(false);
    expect(passwordSchema.safeParse('1234567890').success).toBe(false);
    expect(passwordSchema.safeParse('Abidjan2026!').success).toBe(true);
  });
  it('inscription : e-mail ou téléphone obligatoire', () => {
    const base = { firstName: 'Aya', lastName: 'Koné', password: 'Abidjan2026!' };
    expect(registerSchema.safeParse(base).success).toBe(false);
    expect(registerSchema.parse({ ...base, phone: '0707123456' }).phone).toBe('+2250707123456');
    expect(registerSchema.parse({ ...base, email: 'AYA@x.ci', phone: '' })).toMatchObject({ email: 'aya@x.ci', phone: undefined });
    expect(registerSchema.safeParse({ ...base, phone: '0907123456' }).success).toBe(false);
  });
  it('connexion et réinitialisation', () => {
    expect(loginSchema.parse({ identifier: '0505050505', password: 'x' }).identifier.kind).toBe('phone');
    expect(resetPasswordSchema.safeParse({ identifier: 'a@b.ci', code: '12345', newPassword: 'Abidjan2026!' }).success).toBe(false);
  });
});

describe('environnement API — règles de sécurité', () => {
  const env = {
    DATABASE_URL: 'mysql://u:p@h:3306/d', REDIS_URL: 'redis://h', MEILISEARCH_HOST: 'http://h:7700', MEILISEARCH_API_KEY: 'x'.repeat(16),
    JWT_ACCESS_SECRET: 's'.repeat(32), OTP_PEPPER: 'p'.repeat(32), PAYOUT_DATA_KEY: Buffer.alloc(32, 1).toString('base64'),
  };
  it('OTP en journal interdit hors DEVELOPMENT', () => {
    expect(() => parseEnv(apiEnvSchema, { ...env, OTP_DELIVERY: 'log', APP_ENV: 'PRODUCTION' })).toThrow(/OTP_DELIVERY/);
    expect(() => parseEnv(apiEnvSchema, { ...env, APP_ENV: 'STAGING' })).toThrow(/CLAMAV_HOST/);
    expect(parseEnv(apiEnvSchema, { ...env, APP_ENV: 'STAGING', CLAMAV_HOST: 'clamav' }).CLAMAV_PORT).toBe(3310);
    expect(parseEnv(apiEnvSchema, { ...env, OTP_DELIVERY: 'log', APP_ENV: 'DEVELOPMENT' }).OTP_DELIVERY).toBe('log');
  });
  it('cookies non sécurisés interdits en PRODUCTION', () => {
    expect(() => parseEnv(apiEnvSchema, { ...env, COOKIE_SECURE: 'false', APP_ENV: 'PRODUCTION', CLAMAV_HOST: 'c' })).toThrow(/COOKIE_SECURE/);
  });
  it('secrets trop courts refusés', () => {
    expect(() => parseEnv(apiEnvSchema, { ...env, JWT_ACCESS_SECRET: 'court' })).toThrow(/JWT_ACCESS_SECRET/);
  });
});
