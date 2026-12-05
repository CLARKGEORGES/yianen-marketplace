import { Injectable } from '@nestjs/common';
import { PrismaService } from '../infra/prisma.service';
import { RedisService } from '../infra/redis.service';
import { SearchService } from '../infra/search.service';
import { withTimeout } from '../common/with-timeout';

export type CheckName = 'mysql' | 'redis' | 'meilisearch';
export interface CheckResult { status: 'up' | 'down'; latencyMs: number; error?: string }
export interface ReadinessReport { status: 'ok' | 'degraded'; checks: Record<CheckName, CheckResult> }

const TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService, private readonly search: SearchService) {}

  private async check(fn: (signal: AbortSignal) => Promise<void>): Promise<CheckResult> {
    const start = performance.now();
    try {
      await withTimeout(TIMEOUT_MS, fn);
      return { status: 'up', latencyMs: Math.round(performance.now() - start) };
    } catch (e) {
      // Message générique : ne pas exposer d'hôte ni d'identifiant
      const msg = e instanceof Error && e.message.startsWith('Délai') ? e.message : 'injoignable';
      return { status: 'down', latencyMs: Math.round(performance.now() - start), error: msg };
    }
  }

  async readiness(): Promise<ReadinessReport> {
    const [mysql, redis, meilisearch] = await Promise.all([
      this.check(() => this.prisma.ping()),
      this.check(() => this.redis.ping()),
      this.check((signal) => this.search.ping(signal)),
    ]);
    const checks = { mysql, redis, meilisearch };
    return { status: Object.values(checks).every((c) => c.status === 'up') ? 'ok' : 'degraded', checks };
  }
}
