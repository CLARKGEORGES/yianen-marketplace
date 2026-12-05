// Appels à l'API depuis le serveur Next.js (rendu des pages publiques, référencement).

/** URL de l'API côté serveur (réseau interne). Obligatoire hors développement. */
export function apiUrl(): string {
  const url = process.env.API_INTERNAL_URL;
  if (url) return url.replace(/\/$/, '');
  if (process.env.NODE_ENV === 'production') throw new Error('API_INTERNAL_URL manquant');
  return 'http://localhost:4000';
}

/** Adresse publique du site (liens canoniques, plan du site, données structurées). */
export function siteUrl(): string {
  return (process.env.PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export class ApiUnavailable extends Error {}

/**
 * GET public mis en cache `revalidate` secondes (ISR) ; null si la ressource n'existe pas.
 * Toute autre erreur est remontée : la page affiche un état d'erreur plutôt qu'un contenu inventé.
 */
export async function apiGet<T>(path: string, revalidate = 60): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}/v1${path}`, { next: { revalidate }, signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
  } catch (e) {
    throw new ApiUnavailable(`API injoignable : ${(e as Error).message}`);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiUnavailable(`API ${res.status} sur ${path}`);
  return (await res.json()) as T;
}

/** Construit la chaîne de requête de recherche à partir des paramètres d'URL de la page. */
export function searchQuery(sp: Record<string, string | string[] | undefined>, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };
  for (const k of ['q', 'brand', 'priceMin', 'priceMax', 'rating', 'inStock', 'onSale', 'sort', 'page']) {
    const v = one(k);
    if (v) q.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  q.set('perPage', '24');
  return q.toString();
}
