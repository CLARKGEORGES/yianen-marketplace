'use client';
import { AlertTriangle, Clock, Package, Scale, ShoppingBag, Truck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { Alert, Card, StatCard } from '@yianen/ui';
import { TrendChart } from '@yianen/ui/charts';
import { dayFr, fcfa, Loaded, Section, useResource } from '@yianen/web';
import type { Dashboard } from '@/lib/types';

const sumOf = (r: Record<string, number>, keys: string[]) => keys.reduce((a, k) => a + (r[k] ?? 0), 0);

export default function Page() {
  const res = useResource<Dashboard>('/seller/dashboard');
  return (
    <Loaded resource={res}>
      {(d) => (
        <div className="flex flex-col gap-8">
          {d.orders.PENDING_SELLER ? (
            <Alert tone="warning" title={`${d.orders.PENDING_SELLER} commande(s) à accepter`}
              action={<Link className="self-center text-sm font-semibold text-primary-700 underline" href="/commandes?statut=PENDING_SELLER">Traiter</Link>}>
              Sans réponse avant l’échéance, la commande est annulée automatiquement.
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Ventes 30 jours" value={fcfa(d.sales30d.amount)} hint={`${d.sales30d.orders} commande(s)`} icon={ShoppingBag} />
            <StatCard label="À préparer" value={String(sumOf(d.orders, ['ACCEPTED', 'PREPARING']))} hint="Acceptées ou en préparation" icon={Clock} />
            <StatCard label="Collectes en attente" value={String(d.pendingPickups)} icon={Truck} />
            <StatCard label="Litiges ouverts" value={String(d.openDisputes)} icon={Scale} />
          </div>
          {d.wallet ? (
            <Section title="Soldes" actions={<Link href="/finances" className="text-sm font-semibold text-primary-700 underline">Détail et reversements</Link>}>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label="Disponible" value={fcfa(d.wallet.available)} icon={Wallet} />
                <StatCard label="En attente (48 h après livraison)" value={fcfa(d.wallet.pending)} />
                <StatCard label="Bloqué (retenues)" value={fcfa(d.wallet.blocked)} />
                <StatCard label="Dette" value={fcfa(d.wallet.debt)} />
              </div>
            </Section>
          ) : null}
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            {d.sales30d.byDay.length ? (
              <TrendChart title="Chiffre d’affaires par jour (30 j)" description="Sous-total articles des commandes confirmées"
                data={d.sales30d.byDay.map((x) => ({ label: dayFr(`${x.day}T12:00:00Z`), value: Number(x.amount) }))} />
            ) : (
              <Card className="flex items-center justify-center p-10 text-sm text-muted">Aucune vente sur les 30 derniers jours.</Card>
            )}
            <Section title="Catalogue">
              <Card className="flex flex-col gap-3 p-5 text-sm">
                <p className="flex justify-between"><span>En ligne</span><strong>{d.products.PUBLISHED ?? 0}</strong></p>
                <p className="flex justify-between"><span>En modération</span><strong>{d.products.PENDING_REVIEW ?? 0}</strong></p>
                <p className="flex justify-between"><span>Refusés</span><strong>{d.products.REJECTED ?? 0}</strong></p>
                <p className="flex justify-between"><span>Brouillons</span><strong>{d.products.DRAFT ?? 0}</strong></p>
                <p className="flex items-center justify-between"><span className="inline-flex items-center gap-1">{d.lowStock ? <AlertTriangle className="size-4 text-accent-800" aria-hidden /> : null}Variantes en stock bas</span><strong>{d.lowStock}</strong></p>
                <Link href="/produits" className="inline-flex items-center gap-1 font-semibold text-primary-700 underline"><Package className="size-4" aria-hidden />Gérer le catalogue</Link>
              </Card>
            </Section>
          </div>
        </div>
      )}
    </Loaded>
  );
}
