'use client';
import { safeReturn as safe } from '@yianen/web';

export { Field, fieldErrors } from '@yianen/web';
/** Évite les redirections ouvertes : uniquement des chemins internes (par défaut, l'espace client). */
export const safeReturn = (v: string | null) => safe(v, '/compte');
