'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CartView } from './types';
import { useAuth } from './auth';

const TOKEN_KEY = 'yn_cart';
const empty: CartView = { lines: [], groups: [], itemsCount: 0, subtotal: '0', hasIssues: false };

const storage = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* navigation privée */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* idem */ } },
};

interface CartState {
  cart: CartView; ready: boolean;
  refresh: () => Promise<void>;
  add: (variantId: string, quantity: number) => Promise<void>;
  setQuantity: (variantId: string, quantity: number) => Promise<void>;
  remove: (variantId: string) => Promise<void>;
}
const Ctx = createContext<CartState | null>(null);

/** Panier : invité (jeton opaque conservé sur l'appareil) ou client ; fusionné à la connexion. */
export function CartProvider({ children }: { children: ReactNode }) {
  const { api, status } = useAuth();
  const [cart, setCart] = useState<CartView>(empty);
  const [ready, setReady] = useState(false);
  const guest = status !== 'authenticated';

  const call = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const token = guest ? storage.get() : null;
    const v = await api<CartView>(path, { method, body, headers: token ? { 'x-cart-token': token } : {} });
    if (v.cartToken && guest) storage.set(v.cartToken);
    setCart(v);
  }, [api, guest]);

  const refresh = useCallback(async () => { await call('/cart'); setReady(true); }, [call]);

  useEffect(() => {
    if (status === 'loading') return;
    (async () => {
      // À la connexion, le panier invité rejoint le panier du compte
      const token = storage.get();
      if (status === 'authenticated' && token) {
        try { await api('/cart/merge', { method: 'POST', headers: { 'x-cart-token': token } }); } catch { /* panier invité déjà fusionné ou expiré */ }
        storage.clear();
      }
      await refresh().catch(() => setReady(true));
    })();
  }, [status, api, refresh]);

  const value = useMemo<CartState>(() => ({
    cart, ready, refresh,
    add: (variantId, quantity) => call('/cart/items', 'POST', { variantId, quantity }),
    setQuantity: (variantId, quantity) => call(`/cart/items/${variantId}`, 'PATCH', { quantity }),
    remove: (variantId) => call(`/cart/items/${variantId}`, 'DELETE'),
  }), [cart, ready, refresh, call]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const v = useContext(Ctx);
  if (!v) throw new Error('CartProvider manquant');
  return v;
}
