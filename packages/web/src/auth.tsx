'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { parse, rawRequest, readCookie, type RequestOptions } from './client-api';

export interface PublicUser {
  publicId: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null;
  emailVerified: boolean; phoneVerified: boolean; roles: string[]; permissions?: string[]; sellerIds?: string[];
}
export type ApiFn = <T>(path: string, o?: RequestOptions) => Promise<T>;

export interface AuthState {
  status: 'loading' | 'anonymous' | 'authenticated';
  user: PublicUser | null;
  /** Appel authentifié ; renouvelle la session une fois en cas d'expiration du jeton. */
  api: ApiFn;
  login: (identifier: string, password: string) => Promise<PublicUser>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
  /** Permission plateforme (affichage seulement : l'API reste seule juge). */
  can: (permission: string) => boolean;
}
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children, onSignedIn }: { children: ReactNode; onSignedIn?: (api: ApiFn) => Promise<void> }) {
  const token = useRef<string | null>(null);
  const refreshing = useRef<Promise<boolean> | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthState['status']>('loading');

  // Jeton d'accès en mémoire uniquement ; le cookie httpOnly de rafraîchissement n'est jamais lisible par JavaScript
  const refresh = useCallback(async () => {
    if (refreshing.current) return refreshing.current;
    refreshing.current = (async () => {
      const csrf = readCookie('yn_csrf');
      if (!csrf) return false;
      try {
        const r = await parse<{ accessToken: string }>(await rawRequest('/auth/refresh', { method: 'POST', headers: { 'x-csrf-token': csrf } }));
        token.current = r.accessToken;
        return true;
      } catch {
        token.current = null;
        return false;
      } finally {
        setTimeout(() => { refreshing.current = null; }, 0);
      }
    })();
    return refreshing.current;
  }, []);

  const api = useCallback(async <T,>(path: string, o: RequestOptions = {}): Promise<T> => {
    let res = await rawRequest(path, { ...o, token: token.current });
    if (res.status === 401 && (await refresh())) res = await rawRequest(path, { ...o, token: token.current });
    if (res.status === 401) { token.current = null; setUser(null); setStatus('anonymous'); }
    return parse<T>(res);
  }, [refresh]);

  const reloadUser = useCallback(async () => {
    const me = await parse<PublicUser>(await rawRequest('/me', { token: token.current }));
    setUser(me);
    setStatus('authenticated');
  }, []);

  useEffect(() => {
    (async () => {
      if (await refresh()) {
        try { await reloadUser(); return; } catch { /* session invalide */ }
      }
      setStatus('anonymous');
    })();
  }, [refresh, reloadUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const r = await parse<{ accessToken: string; user: PublicUser }>(await rawRequest('/auth/login', { method: 'POST', body: { identifier, password } }));
    token.current = r.accessToken;
    setUser(r.user);
    setStatus('authenticated');
    await onSignedIn?.(api).catch(() => undefined);
    return r.user;
  }, [api, onSignedIn]);

  const logout = useCallback(async () => {
    const csrf = readCookie('yn_csrf');
    try { await rawRequest('/auth/logout', { method: 'POST', headers: csrf ? { 'x-csrf-token': csrf } : {} }); } catch { /* hors ligne : session locale effacée quand même */ }
    token.current = null;
    setUser(null);
    setStatus('anonymous');
  }, []);

  const can = useCallback((p: string) => !!user?.permissions?.includes(p), [user]);
  const value = useMemo(() => ({ status, user, api, login, logout, reloadUser, can }), [status, user, api, login, logout, reloadUser, can]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider manquant');
  return v;
}

export const displayName = (u: PublicUser | null) => (u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || u.phone || 'Mon compte' : '');
