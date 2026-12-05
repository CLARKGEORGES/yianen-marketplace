import type { NextRequest } from 'next/server';

/**
 * Relais même origine vers l'API (/v1/*) : le navigateur ne parle qu'au site, les cookies de session
 * (httpOnly, SameSite=Strict, chemin /v1/auth) et le jeton CSRF fonctionnent sans CORS.
 * Seuls les en-têtes utiles sont transmis ; l'IP cliente est propagée (X-Forwarded-For) pour les limites de débit.
 */
const FORWARD_REQUEST = ['accept', 'authorization', 'content-type', 'cookie', 'idempotency-key', 'user-agent', 'x-cart-token', 'x-csrf-token', 'x-request-id', 'x-seller-id', 'x-forwarded-for'];
const FORWARD_RESPONSE = ['content-type', 'x-cart-token', 'x-request-id', 'retry-after', 'cache-control'];
const MAX_BODY = 1_048_576;

/** URL de l'API côté serveur (réseau interne). Obligatoire hors développement. */
export function apiInternalUrl(): string {
  const url = process.env.API_INTERNAL_URL;
  if (url) return url.replace(/\/$/, '');
  if (process.env.NODE_ENV === 'production') throw new Error('API_INTERNAL_URL manquant');
  return 'http://localhost:4000';
}

export function createRelay(apiUrl: () => string = apiInternalUrl) {
  return async function relay(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
    const { path } = await ctx.params;
    if (path.some((p) => p === '..' || p.includes('/'))) return new Response(null, { status: 400 });
    const target = `${apiUrl()}/v1/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
    const headers = new Headers();
    for (const h of FORWARD_REQUEST) {
      const v = req.headers.get(h);
      if (v) headers.set(h, v);
    }
    let body: ArrayBuffer | undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await req.arrayBuffer();
      if (body.byteLength > MAX_BODY) return Response.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Requête trop volumineuse' } }, { status: 413 });
    }
    let upstream: Response;
    try {
      upstream = await fetch(target, { method: req.method, headers, body, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    } catch {
      return Response.json({ error: { code: 'API_UNAVAILABLE', message: 'Service momentanément indisponible, veuillez réessayer.' } }, { status: 502 });
    }
    const out = new Headers();
    for (const h of FORWARD_RESPONSE) {
      const v = upstream.headers.get(h);
      if (v) out.set(h, v);
    }
    for (const c of upstream.headers.getSetCookie()) out.append('set-cookie', c);
    out.set('cache-control', 'no-store');
    return new Response(upstream.status === 204 ? null : await upstream.arrayBuffer(), { status: upstream.status, headers: out });
  };
}
