'use client';

/** Erreur API au format commun { error: { code, message, details } }. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message); }
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}

export interface RequestOptions { method?: string; body?: unknown; token?: string | null; headers?: Record<string, string> }

/** Appel brut à l'API via le relais même origine (/v1). */
export async function rawRequest(path: string, o: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json', ...(o.headers ?? {}) };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  if (o.token) headers.authorization = `Bearer ${o.token}`;
  return fetch(`/v1${path}`, { method: o.method ?? 'GET', headers, body: o.body === undefined ? undefined : JSON.stringify(o.body), credentials: 'same-origin', cache: 'no-store' });
}

export async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'Une erreur est survenue. Veuillez réessayer.', e?.details);
  }
  return json as T;
}

/** Message d'erreur affichable (jamais de détail technique). */
export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Connexion impossible. Vérifiez votre réseau puis réessayez.');

/** Clé d'idempotence d'une tentative (une par action utilisateur). */
export const idempotencyKey = () => `web-${crypto.randomUUID()}`;

/** Envoi direct vers le stockage objet à partir d'un formulaire présigné délivré par l'API (le fichier ne transite pas par le site). */
export async function uploadPresigned(upload: { url: string; fields: Record<string, string> }, file: File | Blob): Promise<void> {
  const form = new FormData();
  for (const [k, v] of Object.entries(upload.fields)) form.append(k, v);
  form.append('Content-Type', file.type || 'application/octet-stream');
  form.append('file', file);
  const res = await fetch(upload.url, { method: 'POST', body: form });
  if (res.status >= 300) throw new ApiError(res.status, 'UPLOAD_FAILED', 'L’envoi du fichier a échoué. Vérifiez sa taille et son format.');
}
