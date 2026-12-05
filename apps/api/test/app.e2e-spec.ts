import 'reflect-metadata';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../src/bootstrap';
import { loadApiEnv } from '../src/config/env';

// Utilise les variables d'environnement du CI / docker compose ; valeurs locales par défaut.
const env = () => loadApiEnv({
  DATABASE_URL: process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  MEILISEARCH_HOST: process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700',
  MEILISEARCH_API_KEY: process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min',
  CORS_ORIGINS: 'http://localhost:3000',
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-0123',
  OTP_PEPPER: 'test-pepper-test-pepper-test-pepper-0123',
  PAYOUT_DATA_KEY: 'dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktMDEyMzQ=',
});

describe('API — socle (e2e, services réels)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp(env(), { logger: false });
    await app.init();
  });
  afterAll(() => app.close());

  it('GET /health/live → 200', async () => {
    const r = await request(app.getHttpServer()).get('/health/live').expect(200);
    expect(r.body).toEqual({ status: 'ok' });
  });

  it('GET /health/ready → 200, MySQL + Redis + Meilisearch opérationnels', async () => {
    const r = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(r.body.status).toBe('ok');
    for (const k of ['mysql', 'redis', 'meilisearch']) expect(r.body.checks[k].status).toBe('up');
  });

  it('route inconnue → format d’erreur unique + identifiant de requête', async () => {
    const r = await request(app.getHttpServer()).get('/v1/inexistant').expect(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
    expect(r.body.error.requestId).toBe(r.headers['x-request-id']);
  });

  it('reprend un X-Request-Id sûr, remplace un identifiant suspect', async () => {
    const ok = await request(app.getHttpServer()).get('/health/live').set('X-Request-Id', 'abc-12345678');
    expect(ok.headers['x-request-id']).toBe('abc-12345678');
    const bad = await request(app.getHttpServer()).get('/health/live').set('X-Request-Id', '<script>');
    expect(bad.headers['x-request-id']).toMatch(/^[0-9A-Z]{26}$/);
  });

  it('en-têtes de sécurité (helmet) et pas de X-Powered-By', async () => {
    const r = await request(app.getHttpServer()).get('/health/live');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('CORS limité aux origines configurées', async () => {
    const allowed = await request(app.getHttpServer()).get('/health/live').set('Origin', 'http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    const denied = await request(app.getHttpServer()).get('/health/live').set('Origin', 'https://pirate.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('corps JSON > 1 Mo refusé', async () => {
    const r = await request(app.getHttpServer()).post('/v1/inexistant').set('Content-Type', 'application/json').send(JSON.stringify({ x: 'a'.repeat(1_100_000) }));
    expect(r.status).toBe(413);
    expect(r.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('API — dépendance indisponible', () => {
  it('GET /health/ready → 503 sans divulguer d’hôte', async () => {
    const app = await createApp({ ...env(), REDIS_URL: 'redis://127.0.0.1:1', MEILISEARCH_HOST: 'http://127.0.0.1:1' }, { logger: false });
    await app.init();
    const r = await request(app.getHttpServer()).get('/health/ready').expect(503);
    expect(r.body.status).toBe('degraded');
    expect(r.body.checks.mysql.status).toBe('up');
    expect(r.body.checks.redis).toMatchObject({ status: 'down', error: 'injoignable' });
    expect(JSON.stringify(r.body)).not.toContain('127.0.0.1');
    await app.close();
  });
});
