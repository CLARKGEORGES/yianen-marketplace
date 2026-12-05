'use client';
import { Boxes, ClipboardCheck, FileClock, Landmark, LayoutDashboard, PackageCheck, Scale, Settings, ShoppingCart, Store, Truck, type LucideIcon } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, EmptyState, type ShellNavSection } from '@yianen/ui';
import { displayName, RequireAuth, useAuth } from '@yianen/web';
import { isStaff } from '@/lib/access';

/** Entrées du menu : affichées selon les permissions (l'API reste seule juge de chaque action). */
const NAV: { title?: string; items: { label: string; href: string; icon: LucideIcon; perm?: string }[] }[] = [
  { items: [{ label: 'Tableau de bord', href: '/', icon: LayoutDashboard }] },
  { title: 'Marketplace', items: [
    { label: 'Vendeurs', href: '/vendeurs', icon: Store, perm: 'sellers:read' },
    { label: 'Modération', href: '/moderation', icon: ClipboardCheck, perm: 'products:read' },
    { label: 'Commandes', href: '/commandes', icon: ShoppingCart, perm: 'orders:read' },
    { label: 'Litiges', href: '/litiges', icon: Scale, perm: 'tickets:handle' },
  ] },
  { title: 'Opérations', items: [
    { label: 'Logistique', href: '/logistique', icon: Truck, perm: 'logistics:operate' },
    { label: 'Caisse livreurs', href: '/caisse', icon: PackageCheck, perm: 'cod:remit' },
  ] },
  { title: 'Finance', items: [
    { label: 'Reversements', href: '/finance/reversements', icon: Landmark, perm: 'payouts:read' },
    { label: 'Comptabilité', href: '/finance/comptabilite', icon: Boxes, perm: 'finance:read' },
    { label: 'Commissions', href: '/finance/commissions', icon: Boxes, perm: 'commission_rules:read' },
  ] },
  { title: 'Administration', items: [
    { label: 'Paramétrage', href: '/parametres', icon: Settings, perm: 'delivery_config:read' },
    { label: 'Journal d’audit', href: '/audit', icon: FileClock, perm: 'audit_logs:read' },
  ] },
];

function Inner({ children }: { children: ReactNode }) {
  const { user, logout, can } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const sections: ShellNavSection[] = NAV.map((s) => ({ title: s.title, items: s.items.filter((i) => !i.perm || can(i.perm)) })).filter((s) => s.items.length);
  const title = NAV.flatMap((s) => s.items).filter((i) => i.href !== '/' && path.startsWith(i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.label ?? 'Tableau de bord';
  return (
    <AppShell product="Back-office" sections={sections} activeHref={path} title={title}
      user={{ name: displayName(user), role: user?.roles.filter((r) => r !== 'CUSTOMER').join(', ') || 'Personnel' }}
      onSignOut={async () => { await logout(); router.replace('/connexion'); }}>
      {children}
    </AppShell>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <RequireAuth loginPath="/connexion" allow={isStaff}
      denied={<div className="p-8"><EmptyState title="Accès réservé au personnel YIANEN" description="Ce compte n’a aucune permission sur le back-office." /></div>}>
      <Inner>{children}</Inner>
    </RequireAuth>
  );
}

/** Garde d'écran : message clair si la permission manque (l'API refuserait de toute façon). */
export function RequirePermission({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(perm)) return <EmptyState title="Accès non autorisé" description="Votre rôle ne permet pas d’ouvrir cet écran." />;
  return <>{children}</>;
}
