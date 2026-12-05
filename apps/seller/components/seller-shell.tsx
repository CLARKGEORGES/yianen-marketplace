'use client';
import { AlertTriangle, BadgeCheck, LayoutDashboard, Package, Scale, ShoppingBag, Store, Truck, Wallet } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { AppShell, Spinner, type ShellNavSection } from '@yianen/ui';
import { ApiError, displayName, RequireAuth, useAuth, useResource } from '@yianen/web';
import type { Application } from '@/lib/types';

interface SellerCtx { approved: boolean; application: Application | null; reloadApplication: () => Promise<void> }
const Ctx = createContext<SellerCtx | null>(null);
export const useSeller = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('SellerShell manquant');
  return v;
};

const FULL: ShellNavSection[] = [
  { items: [{ label: 'Tableau de bord', href: '/', icon: LayoutDashboard }] },
  { title: 'Ventes', items: [{ label: 'Commandes', href: '/commandes', icon: ShoppingBag }, { label: 'Collectes', href: '/collectes', icon: Truck }, { label: 'Litiges', href: '/litiges', icon: Scale }] },
  { title: 'Catalogue', items: [{ label: 'Produits et stock', href: '/produits', icon: Package }] },
  { title: 'Gestion', items: [{ label: 'Finances', href: '/finances', icon: Wallet }, { label: 'Ma boutique', href: '/boutique', icon: Store }, { label: 'Candidature', href: '/candidature', icon: BadgeCheck }] },
];
const ONBOARDING: ShellNavSection[] = [{ items: [{ label: 'Ma candidature', href: '/candidature', icon: BadgeCheck }] }];
const TITLES: [string, string][] = [['/produits', 'Produits et stock'], ['/commandes', 'Commandes'], ['/collectes', 'Collectes'], ['/finances', 'Finances'], ['/boutique', 'Ma boutique'], ['/litiges', 'Litiges'], ['/candidature', 'Candidature vendeur']];

function Inner({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const app = useResource<Application>('/seller/application');
  const noApplication = app.error instanceof ApiError && app.error.code === 'NO_APPLICATION';
  // Membre d'une boutique (titulaire approuvé ou collaborateur) : accès complet ; sinon, parcours de candidature
  const approved = !!user?.sellerIds?.length;
  const ready = approved || app.data !== undefined || noApplication;
  useEffect(() => {
    if (ready && !approved && path !== '/candidature') router.replace('/candidature');
  }, [ready, approved, path, router]);
  if (!ready) return <div className="flex justify-center py-16"><Spinner label="Chargement…" /></div>;
  const title = TITLES.find(([p]) => path.startsWith(p))?.[1] ?? 'Tableau de bord';
  return (
    <Ctx.Provider value={{ approved, application: app.data ?? null, reloadApplication: app.reload }}>
      <AppShell product="Portail vendeur" sections={approved ? FULL : ONBOARDING} activeHref={path} title={title}
        user={{ name: displayName(user), role: approved ? (app.data?.store?.name ?? 'Vendeur') : 'Candidat vendeur' }}
        onSignOut={async () => { await logout(); router.replace('/connexion'); }}>
        {app.data?.status === 'SUSPENDED' ? (
          <p role="alert" className="mb-4 flex items-center gap-2 rounded-[var(--radius-md)] bg-danger-soft p-3 text-sm text-danger"><AlertTriangle className="size-4" aria-hidden />Boutique suspendue : vos produits ne sont plus visibles. Contactez le support YIANEN.</p>
        ) : null}
        {!approved && path !== '/candidature' ? null : children}
      </AppShell>
    </Ctx.Provider>
  );
}

export function SellerShell({ children }: { children: ReactNode }) {
  return <RequireAuth loginPath="/connexion"><Inner>{children}</Inner></RequireAuth>;
}
