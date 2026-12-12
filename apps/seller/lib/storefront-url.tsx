'use client';
import { createContext, useContext, type ReactNode } from 'react';

/**
 * Adresse publique de la boutique, lue côté serveur à chaque requête (variable STOREFRONT_URL) :
 * la même publication sert n'importe quel domaine, rien n'est figé au moment du build.
 */
const StorefrontUrl = createContext('http://localhost:3000');

export function StorefrontUrlProvider({ value, children }: { value: string; children: ReactNode }) {
  return <StorefrontUrl.Provider value={value.replace(/\/$/, '')}>{children}</StorefrontUrl.Provider>;
}

export const useStorefrontUrl = () => useContext(StorefrontUrl);
