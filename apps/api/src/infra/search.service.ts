import { Inject, Injectable } from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env';

/** Accès Meilisearch (le module de recherche complet arrive en Phase 6). */
@Injectable()
export class SearchService {
  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  async ping(signal?: AbortSignal): Promise<void> {
    const res = await fetch(new URL('/health', this.env.MEILISEARCH_HOST), { signal });
    if (!res.ok) throw new Error(`Meilisearch HTTP ${res.status}`);
    const body = (await res.json()) as { status?: string };
    if (body.status !== 'available') throw new Error(`Meilisearch : ${body.status}`);
  }
}
