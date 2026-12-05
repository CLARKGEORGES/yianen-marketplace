import { ConsoleLogger, INestApplication, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import type { ApiEnv } from './config/env';

/** Configuration commune à main.ts, aux tests e2e et à l'export OpenAPI. */
export async function createApp(env: ApiEnv, options: { logger?: false } = {}): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
    bufferLogs: true,
    logger: options.logger === false ? false : new ConsoleLogger({ json: env.NODE_ENV !== 'development', prefix: 'yianen-api' }),
  });
  return configureApp(app, env);
}

/** Middlewares, sécurité HTTP et préfixe — appliqués aussi aux applications de test. */
export function configureApp(app: NestExpressApplication, env: ApiEnv): NestExpressApplication {
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true, allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id', 'Idempotency-Key'], exposedHeaders: ['X-Request-Id', 'Retry-After'] });
  app.useBodyParser('json', { limit: '1mb' });
  app.setGlobalPrefix('v1', {
    exclude: [{ path: 'health/live', method: RequestMethod.GET }, { path: 'health/ready', method: RequestMethod.GET }],
  });
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('YIANEN MARKETPLACE API')
    .setDescription('API REST de la marketplace YIANEN. Montants en chaînes décimales XOF ; dates ISO 8601 UTC.')
    .setVersion('0.1.0')
    .addBearerAuth()
    .addCookieAuth('yn_rt')
    .build();
  return SwaggerModule.createDocument(app, config);
}
