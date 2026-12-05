import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { API_ENV, type ApiEnv } from '../config/env';

/** Client Prisma unique (connexion paresseuse : ouverte à la première requête). */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.client = createPrismaClient(env.DATABASE_URL);
  }

  async ping(): Promise<void> {
    await this.client.$queryRawUnsafe('SELECT 1');
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
