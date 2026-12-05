'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Spinner } from '@yianen/ui';
import { useAuth, type PublicUser } from './auth';

/**
 * Espace réservé : sans session, redirection vers la connexion puis retour à la page demandée.
 * `allow` filtre l'affichage (ex. personnel uniquement) ; l'API vérifie les droits à chaque appel.
 */
export function RequireAuth({ children, loginPath = '/connexion', allow, denied }: {
  children: ReactNode; loginPath?: string; allow?: (u: PublicUser) => boolean; denied?: ReactNode;
}) {
  const { status, user } = useAuth();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (status === 'anonymous') router.replace(`${loginPath}?retour=${encodeURIComponent(path)}`);
  }, [status, router, path, loginPath]);
  if (status !== 'authenticated' || !user) return <div className="flex justify-center py-16"><Spinner label="Chargement…" /></div>;
  if (allow && !allow(user)) return <>{denied ?? null}</>;
  return <>{children}</>;
}
