import { createRelay } from '@yianen/web/relay';

/** Relais même origine vers l'API (/v1/*) — voir @yianen/web/relay. */
export const dynamic = 'force-dynamic';
const relay = createRelay();
export { relay as GET, relay as POST, relay as PUT, relay as PATCH, relay as DELETE };
