import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildOpenApi, createApp } from './bootstrap';
import { loadApiEnv } from './config/env';

/** Exporte la spécification OpenAPI sans démarrer le serveur ni se connecter aux services. */
async function main() {
  const out = resolve(process.argv[2] ?? 'openapi.json');
  const env = loadApiEnv({
    DATABASE_URL: 'mysql://openapi:openapi@127.0.0.1:1/openapi', REDIS_URL: 'redis://127.0.0.1:1',
    MEILISEARCH_HOST: 'http://127.0.0.1:1', MEILISEARCH_API_KEY: 'openapi-export-only',
    JWT_ACCESS_SECRET: 'openapi-export-only-openapi-export-only', OTP_PEPPER: 'openapi-export-only-openapi-export-only', PAYOUT_DATA_KEY: Buffer.alloc(32).toString('base64'),
  });
  const app = await createApp(env, { logger: false });
  await app.init();
  writeFileSync(out, JSON.stringify(buildOpenApi(app), null, 2) + '\n');
  await app.close();
  process.stdout.write(`OpenAPI écrit dans ${out}\n`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
