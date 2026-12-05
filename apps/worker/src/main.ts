import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadWorkerEnv } from './env';
import { WorkerModule } from './worker.module';

async function main() {
  const env = loadWorkerEnv();
  const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(env), {
    logger: new ConsoleLogger({ json: env.NODE_ENV !== 'development', prefix: 'yianen-worker' }),
  });
  app.enableShutdownHooks();
  Logger.log(`Worker YIANEN démarré (${env.APP_ENV})`, 'Bootstrap');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
