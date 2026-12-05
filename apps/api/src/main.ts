import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { buildOpenApi, createApp } from './bootstrap';
import { loadApiEnv } from './config/env';

async function main() {
  const env = loadApiEnv();
  const app = await createApp(env);
  if (env.SWAGGER_ENABLED && env.APP_ENV !== 'PRODUCTION') {
    SwaggerModule.setup('docs', app, buildOpenApi(app));
  }
  await app.listen(env.API_PORT, '0.0.0.0');
  Logger.log(`API YIANEN prête sur le port ${env.API_PORT} (${env.APP_ENV})`, 'Bootstrap');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
