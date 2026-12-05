'use client';
import { ClipboardCheck, Landmark, Scale, ShoppingCart, Store, Truck, Wallet } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, StatCard } from '@yianen/ui';
import { fcfa, Loaded, Section, useResource } from '@yianen/web';
import type { AdminDashboard } from '@/lib/types';

const n = (r: Record<string, number> | undefined, ...keys: string[]) => keys.reduce((a, k) => a + (r?.[k] ?? 0), 0);

/** Ligne de file d'attente : libellé, nombre, lien vers l'écran de traitement. */
function Queue({ label, count, href }: { label: string; count: number; href: string }) {
  return (
    <Link href={href} className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm hover:bg-subtle">
      <span>{label}</span>
      <span className={`min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-bold ${count ? 'bg-accent-700 text-white' : 'bg-subtle text-muted'}`}>{count}</span>
    </Link>
  );
}
function Block({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="flex flex-col gap-1 p-4"><h3 className="mb-1 px-3 text-sm font-bold">{title}</h3>{children}</Card>;
}

export default function Page() {
  const res = useResource<AdminDashboard>('/admin/dashboard');
  return (
    <Loaded resource={res}>
      {(d) => (
        <div className="flex flex-col gap-8">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {d.orders24h ? <StatCard label="Commandes 24 h" value={String(d.orders24h.count)} hint={fcfa(d.orders24h.amount)} icon={ShoppingCart} /> : null}
            {d.sellers ? <StatCard label="Vendeurs actifs" value={String(d.sellers.APPROVED ?? 0)} hint={`${d.sellers.PENDING ?? 0} dossier(s) à examiner`} icon={Store} /> : null}
            {d.openDisputes !== undefined ? <StatCard label="Litiges ouverts" value={String(d.openDisputes)} icon={Scale} /> : null}
            {d.payouts ? <StatCard label="Reversements à traiter" value={String(n(d.payouts, 'REQUESTED', 'PREPARED', 'APPROVED'))} icon={Wallet} /> : null}
          </div>
          <Section title="Files d’attente">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {d.sellers || d.productsPendingReview !== undefined ? (
                <Block title="Marketplace">
                  {d.sellers ? <Queue label="Dossiers vendeurs à examiner" count={d.sellers.PENDING ?? 0} href="/vendeurs?statut=PENDING" /> : null}
                  {d.productsPendingReview !== undefined ? <Queue label="Produits à modérer" count={d.productsPendingReview} href="/moderation" /> : null}
                  {d.openDisputes !== undefined ? <Queue label="Litiges ouverts" count={d.openDisputes} href="/litiges" /> : null}
                </Block>
              ) : null}
              {d.subOrders ? (
                <Block title="Commandes vendeurs">
                  <Queue label="En attente d’acceptation" count={n(d.subOrders, 'PENDING_SELLER')} href="/commandes" />
                  <Queue label="En préparation" count={n(d.subOrders, 'ACCEPTED', 'PREPARING')} href="/commandes" />
                  <Queue label="Contrôle refusé au hub" count={n(d.subOrders, 'QC_FAILED')} href="/logistique?onglet=hub" />
                  <Queue label="Échec de livraison" count={n(d.subOrders, 'DELIVERY_FAILED')} href="/logistique?onglet=envois" />
                </Block>
              ) : null}
              {d.pickupsToSchedule !== undefined ? (
                <Block title="Logistique">
                  <Queue label="Collectes à planifier" count={d.pickupsToSchedule} href="/logistique?onglet=collectes" />
                  <Queue label="Sous-commandes au hub (réception / contrôle)" count={n(d.subOrders, 'AT_HUB')} href="/logistique?onglet=hub" />
                  <Queue label="Envois en cours" count={n(d.shipmentsActive, 'PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY')} href="/logistique?onglet=envois" />
                  <Queue label="Tentatives échouées / retours" count={n(d.shipmentsActive, 'FAILED_ATTEMPT', 'RETURNING')} href="/logistique?onglet=envois" />
                </Block>
              ) : null}
              {d.cash ? (
                <Block title="Caisse">
                  <Queue label="Espèces non remises" count={n(d.cash, 'COLLECTED')} href="/caisse" />
                  <Queue label="Remises à rapprocher" count={n(d.cash, 'REMITTED')} href="/caisse" />
                  <Queue label="Écarts de caisse" count={n(d.cash, 'DISCREPANCY')} href="/caisse" />
                </Block>
              ) : null}
              {d.payouts ? (
                <Block title="Finance">
                  <Queue label="Reversements demandés" count={n(d.payouts, 'REQUESTED')} href="/finance/reversements" />
                  <Queue label="À approuver" count={n(d.payouts, 'PREPARED')} href="/finance/reversements" />
                  <Queue label="Approuvés, à exécuter" count={n(d.payouts, 'APPROVED')} href="/finance/reversements" />
                  <Queue label="Moyens de reversement à vérifier" count={d.payoutMethodsPending ?? 0} href="/finance/reversements?onglet=moyens" />
                </Block>
              ) : null}
              {d.commissionRulesPending !== undefined || d.rateCardsPending !== undefined ? (
                <Block title="Paramétrage (double validation)">
                  {d.commissionRulesPending !== undefined ? <Queue label="Règles de commission à approuver" count={d.commissionRulesPending} href="/finance/commissions" /> : null}
                  {d.rateCardsPending !== undefined ? <Queue label="Grilles de livraison à approuver" count={d.rateCardsPending} href="/parametres" /> : null}
                </Block>
              ) : null}
            </div>
          </Section>
          <p className="flex items-center gap-2 text-xs text-muted"><ClipboardCheck className="size-4" aria-hidden />Chiffres calculés en direct sur la base de production. <Landmark className="size-4" aria-hidden />Aucun montant estimé. <Truck className="size-4" aria-hidden />Les écrans affichés dépendent de votre rôle.</p>
        </div>
      )}
    </Loaded>
  );
}
