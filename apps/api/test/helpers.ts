import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import Redis from 'ioredis';
import { ulid } from 'ulid';
import type { OtpPurpose } from '@yianen/database';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadApiEnv, type ApiEnv } from '../src/config/env';
import { OtpSender } from '../src/auth/otp.service';
import { DocumentScanner, type ScanResult } from '../src/storage/scanner';

export const testEnv = (over: Record<string, string> = {}): ApiEnv => loadApiEnv({
  DATABASE_URL: process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  MEILISEARCH_HOST: process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700',
  MEILISEARCH_API_KEY: process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min',
  JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-0123',
  OTP_PEPPER: 'test-pepper-test-pepper-test-pepper-0123',
  PAYOUT_DATA_KEY: 'dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktMDEyMzQ=',
  COOKIE_SECURE: 'false',
  CORS_ORIGINS: 'http://localhost:3000',
  NODE_ENV: 'test',
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000',
  S3_FORCE_PATH_STYLE: 'true',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'test',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'testtest',
  S3_REGION: 'us-east-1',
  S3_BUCKET_PUBLIC: 'test-yianen-public',
  S3_BUCKET_PRIVATE: 'test-yianen-private',
  MEILISEARCH_PRODUCTS_INDEX: 'test_products',
  ...over,
});

/** Boîte aux lettres de test : capture les codes au lieu de les envoyer. */
export class CapturingOtpSender extends OtpSender {
  readonly sent: { target: string; channel: string; code: string; purpose: OtpPurpose }[] = [];
  async send(target: string, channel: 'email' | 'sms', code: string, purpose: OtpPurpose) {
    this.sent.push({ target, channel, code, purpose });
  }
  last(target: string, purpose?: OtpPurpose) {
    return [...this.sent].reverse().find((s) => s.target === target && (!purpose || s.purpose === purpose))?.code;
  }
}

/** Antivirus de test : signale le fichier de test EICAR standard. */
export class TestScanner extends DocumentScanner {
  async scan(data: Buffer): Promise<ScanResult> {
    return data.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') ? { status: 'INFECTED', signature: 'Eicar-Test-Signature' } : { status: 'CLEAN' };
  }
}

export async function buildApp(over: Record<string, string> = {}) {
  const env = testEnv(over);
  const otp = new CapturingOtpSender();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
    .overrideProvider(OtpSender).useValue(otp)
    .overrideProvider(DocumentScanner).useValue(new TestScanner())
    .compile();
  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }), env);
  await app.init();
  return { app, otp, env };
}

export async function flushRateLimits() {
  const r = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  const keys = await r.keys('yianen:rl:*');
  if (keys.length) await r.del(...keys);
  r.disconnect();
}

export const uniqueEmail = () => `test-${ulid().toLowerCase()}@exemple.ci`;
export const uniquePhone = () => `07${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
export const PASSWORD = 'Abidjan2026!';

/** Extrait les cookies posés par une réponse : { nom: { value, attrs } }. */
export function cookiesOf(res: { headers: Record<string, unknown> }) {
  const raw = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  return Object.fromEntries(raw.map((c) => {
    const [pair, ...attrs] = c.split(';').map((s) => s.trim());
    const i = pair!.indexOf('=');
    return [pair!.slice(0, i), { value: decodeURIComponent(pair!.slice(i + 1)), attrs: attrs.join('; ') }];
  }));
}
