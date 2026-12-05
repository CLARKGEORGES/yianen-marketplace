import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { API_ENV, type ApiEnv } from '../config/env';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.client = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 2, enableOfflineQueue: false });
    this.client.on('error', () => undefined); // l'état est remonté par /health/ready
  }

  async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait' || this.client.status === 'end') await this.client.connect();
  }

  async ping(): Promise<void> {
    await this.ensureConnected();
    const r = await this.client.ping();
    if (r !== 'PONG') throw new Error(`Réponse Redis inattendue : ${r}`);
  }

  async onModuleDestroy() {
    this.client.disconnect();
  }
}
