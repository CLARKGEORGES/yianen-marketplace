'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth';

export interface Resource<T> { data: T | undefined; status: 'loading' | 'error' | 'success'; error: unknown; reload: () => Promise<void> }

/**
 * Chargement d'une ressource authentifiée (null = ne rien charger). Les réponses obsolètes
 * (chemin changé entre-temps) sont ignorées ; `reload` relance après une action.
 */
export function useResource<T>(path: string | null): Resource<T> {
  const { api } = useAuth();
  const [state, setState] = useState<{ data: T | undefined; status: Resource<T>['status']; error: unknown }>({ data: undefined, status: 'loading', error: null });
  const current = useRef(path);
  current.current = path;
  const load = useCallback(async () => {
    if (!path) return;
    setState((s) => ({ ...s, status: s.data === undefined ? 'loading' : s.status }));
    try {
      const data = await api<T>(path);
      if (current.current === path) setState({ data, status: 'success', error: null });
    } catch (error) {
      if (current.current === path) setState((s) => ({ data: s.data, status: 'error', error }));
    }
  }, [api, path]);
  useEffect(() => { void load(); }, [load]);
  return { ...state, reload: load };
}

/** Chaîne de requête sans paramètres vides. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
