import { createApiClient, type ReadinessReport } from '@yianen/api-client';

/** URL de l'API côté serveur (réseau interne). Obligatoire hors développement. */
function apiUrl(): string {
  const url = process.env.API_INTERNAL_URL;
  if (url) return url;
  if (process.env.NODE_ENV === 'production') throw new Error('API_INTERNAL_URL manquant');
  return 'http://localhost:4000';
}

export async function fetchReadiness(): Promise<ReadinessReport | null> {
  try {
    const api = createApiClient({ baseUrl: apiUrl() });
    const { data, error } = await api.GET('/health/ready', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    // 503 : le corps contient quand même le détail des dépendances
    return data ?? (error as ReadinessReport | undefined) ?? null;
  } catch {
    return null;
  }
}
