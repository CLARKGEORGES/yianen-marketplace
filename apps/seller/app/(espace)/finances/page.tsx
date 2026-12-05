'use client';
import { useState } from 'react';
import { Alert, DataTable, StatCard, Tabs, TabsContent, TabsList, TabsTrigger } from '@yianen/ui';
import {
  ActionDialog, AsyncButton, dateShort, ELIGIBILITY_STATUS, fcfa, HOLD_STATUS, idempotencyKey, Loaded, PAYMENT_LABELS, PAYOUT_METHOD_STATUS, PAYOUT_STATUS, qs, Section,
  StatusPill, useAuth, useResource,
} from '@yianen/web';
import { pages, type CommissionRow, type EligibilityRow, type HoldRow, type Paged, type Payout, type PayoutMethod, type Wallet, type WalletEntry } from '@/lib/types';

const BUCKETS: Record<string, string> = { PENDING: 'En attente', AVAILABLE: 'Disponible', BLOCKED: 'Bloqué', PAID_OUT: 'Reversé', DEBT: 'Dette' };
const tableStatus = (r: { status: string; data: unknown }) => (r.status === 'error' ? 'error' : r.data ? 'success' : 'loading') as 'error' | 'success' | 'loading';

function Payouts({ wallet, reloadWallet }: { wallet: Wallet; reloadWallet: () => Promise<void> }) {
  const { api } = useAuth();
  const methods = useResource<PayoutMethod[]>('/seller/finance/payout-methods');
  const payouts = useResource<Payout[]>('/seller/finance/payouts');
  const usable = (methods.data ?? []).filter((m) => m.status === 'ACTIVE' && (!m.usableFrom || new Date(m.usableFrom) <= new Date()));
  const reloadAll = async () => { await Promise.all([methods.reload(), payouts.reload(), reloadWallet()]); };
  return (
    <div className="flex flex-col gap-8">
      <Section title="Moyens de reversement" description="Chaque nouveau moyen est vérifié par la finance YIANEN puis utilisable après un délai de sécurité. Les numéros sont chiffrés et masqués."
        actions={
          <ActionDialog label="Ajouter un moyen" variant="primary" title="Nouveau moyen de reversement" confirmLabel="Enregistrer" success="Moyen enregistré : en attente de vérification"
            fields={[
              { name: 'method', label: 'Type', type: 'select', required: true, options: ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'BANK_TRANSFER'].map((m) => ({ value: m, label: PAYMENT_LABELS[m]! })) },
              { name: 'accountHolder', label: 'Titulaire du compte', required: true, minLength: 3 },
              { name: 'accountIdentifier', label: 'Numéro Mobile Money ou RIB', required: true, minLength: 5 },
              { name: 'bankName', label: 'Banque (virement uniquement)' },
            ]}
            onSubmit={async (v) => { await api('/seller/finance/payout-methods', { method: 'POST', body: v }); await methods.reload(); }} />
        }>
        <DataTable caption="Moyens de reversement" status={tableStatus(methods)} rows={methods.data ?? []} rowKey={(m) => m.id} emptyTitle="Aucun moyen de reversement" onRetry={() => void methods.reload()}
          columns={[
            { key: 'type', header: 'Type', cell: (m) => PAYMENT_LABELS[m.method] ?? m.method },
            { key: 'acc', header: 'Compte', cell: (m) => <span>{m.accountMasked}<span className="block text-xs text-muted">{m.accountHolder}{m.bankName ? ` · ${m.bankName}` : ''}</span></span> },
            { key: 'status', header: 'Statut', cell: (m) => <StatusPill map={PAYOUT_METHOD_STATUS} status={m.status} /> },
            { key: 'from', header: 'Utilisable dès', cell: (m) => (m.usableFrom ? dateShort(m.usableFrom) : '—') },
            { key: 'act', header: 'Action', align: 'right', cell: (m) => (m.status !== 'DISABLED' ? (
              <AsyncButton size="sm" variant="ghost" success="Moyen désactivé" onAction={async () => { await api(`/seller/finance/payout-methods/${m.id}`, { method: 'DELETE' }); await methods.reload(); }}>Désactiver</AsyncButton>
            ) : null) },
          ]} />
      </Section>
      <Section title="Reversements" description={`Disponible : ${fcfa(wallet.available)} · reversements en cours : ${fcfa(wallet.payoutsInProgress ?? '0')} · dette : ${fcfa(wallet.debt)}`}
        actions={
          <ActionDialog label="Demander un reversement" variant="primary" title="Demander un reversement" confirmLabel="Envoyer la demande" success="Demande envoyée à la finance YIANEN"
            disabled={!usable.length || Number(wallet.available) <= 0}
            description="Le montant demandé ne peut dépasser le disponible, diminué des reversements en cours et de la dette. Un seuil minimum s’applique."
            fields={[
              { name: 'amount', label: 'Montant (FCFA)', required: true, inputMode: 'numeric' },
              { name: 'payoutMethodId', label: 'Vers', type: 'select', required: true, options: usable.map((m) => ({ value: m.id, label: `${PAYMENT_LABELS[m.method] ?? m.method} ${m.accountMasked}` })) },
            ]}
            onSubmit={async (v) => { await api('/seller/finance/payouts', { method: 'POST', body: v, headers: { 'idempotency-key': idempotencyKey() } }); await reloadAll(); }} />
        }>
        {!usable.length ? <Alert tone="info">Ajoutez un moyen de reversement et attendez sa vérification pour pouvoir demander un reversement.</Alert> : null}
        <DataTable caption="Mes reversements" status={tableStatus(payouts)} rows={payouts.data ?? []} rowKey={(p) => p.id} emptyTitle="Aucun reversement" onRetry={() => void payouts.reload()}
          columns={[
            { key: 'date', header: 'Demandé le', cell: (p) => dateShort(p.createdAt) },
            { key: 'amount', header: 'Montant', align: 'right', cell: (p) => fcfa(p.amount) },
            { key: 'to', header: 'Vers', cell: (p) => (p.method ? `${PAYMENT_LABELS[p.method.method] ?? p.method.method} ${p.method.accountMasked}` : '—') },
            { key: 'status', header: 'Statut', cell: (p) => <div className="flex flex-col gap-1"><StatusPill map={PAYOUT_STATUS} status={p.status} />{p.failureReason ? <span className="text-xs text-danger">{p.failureReason}</span> : null}</div> },
            { key: 'ref', header: 'Référence', cell: (p) => p.operatorReference ?? '—' },
            { key: 'act', header: 'Action', align: 'right', cell: (p) => (p.status === 'REQUESTED' ? (
              <AsyncButton size="sm" variant="ghost" success="Demande annulée" onAction={async () => { await api(`/seller/finance/payouts/${p.id}/cancel`, { method: 'POST' }); await reloadAll(); }}>Annuler</AsyncButton>
            ) : null) },
          ]} />
      </Section>
    </div>
  );
}

export default function Page() {
  const wallet = useResource<Wallet>('/seller/finance/wallet');
  const [entriesPage, setEntriesPage] = useState(1);
  const [commPage, setCommPage] = useState(1);
  const entries = useResource<Paged<WalletEntry>>(`/seller/finance/entries${qs({ page: entriesPage })}`);
  const commissions = useResource<Paged<CommissionRow>>(`/seller/finance/commissions${qs({ page: commPage })}`);
  const eligibilities = useResource<EligibilityRow[]>('/seller/finance/eligibilities');
  const holds = useResource<HoldRow[]>('/seller/finance/holds');
  return (
    <Loaded resource={wallet}>
      {(w) => (
        <div className="flex flex-col gap-8">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Disponible" value={fcfa(w.available)} hint="Reversable sur demande" />
            <StatCard label="En attente" value={fcfa(w.pending)} hint="Livré depuis moins de 48 h ou non encaissé" />
            <StatCard label="Bloqué" value={fcfa(w.blocked)} hint="Retenues (litiges, retours…)" />
            <StatCard label="Déjà reversé" value={fcfa(w.paidOutTotal)} />
            <StatCard label="Dette" value={fcfa(w.debt)} hint="Déduite des prochains reversements" />
          </div>
          <Tabs defaultValue="reversements">
            <TabsList>
              <TabsTrigger value="reversements">Reversements</TabsTrigger>
              <TabsTrigger value="mouvements">Mouvements</TabsTrigger>
              <TabsTrigger value="disponibilites">Disponibilités</TabsTrigger>
              <TabsTrigger value="commissions">Commissions</TabsTrigger>
              <TabsTrigger value="retenues">Retenues</TabsTrigger>
            </TabsList>
            <TabsContent value="reversements" className="pt-6"><Payouts wallet={w} reloadWallet={wallet.reload} /></TabsContent>
            <TabsContent value="mouvements" className="pt-6">
              <DataTable caption="Mouvements de mes soldes" status={tableStatus(entries)} rows={entries.data?.data ?? []} rowKey={(e) => `${e.at}-${e.bucket}-${e.amount}-${e.eventType}`}
                page={entriesPage} totalPages={entries.data ? pages(entries.data) : 1} onPageChange={setEntriesPage} emptyTitle="Aucun mouvement" onRetry={() => void entries.reload()}
                columns={[
                  { key: 'at', header: 'Date', cell: (e) => dateShort(e.at) },
                  { key: 'desc', header: 'Opération', cell: (e) => e.description },
                  { key: 'bucket', header: 'Solde', cell: (e) => BUCKETS[e.bucket] ?? e.bucket },
                  { key: 'amount', header: 'Montant', align: 'right', cell: (e) => <span className={e.amount.startsWith('-') ? 'text-danger' : 'text-success'}>{e.amount.startsWith('-') ? '' : '+'}{fcfa(e.amount)}</span> },
                ]} />
            </TabsContent>
            <TabsContent value="disponibilites" className="pt-6">
              <DataTable caption="Fonds par ligne livrée" status={tableStatus(eligibilities)} rows={eligibilities.data ?? []} rowKey={(e) => `${e.subOrder}-${e.item}-${e.eligibleAt}`} emptyTitle="Aucune ligne livrée" onRetry={() => void eligibilities.reload()}
                columns={[
                  { key: 'order', header: 'Commande', cell: (e) => <span>{e.subOrder}<span className="block text-xs text-muted">{e.item}</span></span> },
                  { key: 'net', header: 'Net', align: 'right', cell: (e) => fcfa(e.net) },
                  { key: 'at', header: 'Disponible le', cell: (e) => dateShort(e.eligibleAt) },
                  { key: 'status', header: 'Statut', cell: (e) => <div className="flex flex-col gap-1"><StatusPill map={ELIGIBILITY_STATUS} status={e.status} />{!e.paymentReconciled ? <span className="text-xs text-muted">Encaissement à rapprocher</span> : null}</div> },
                  { key: 'blocked', header: 'Bloqué', align: 'right', cell: (e) => (Number(e.blocked) ? fcfa(e.blocked) : '—') },
                ]} />
            </TabsContent>
            <TabsContent value="commissions" className="pt-6">
              <DataTable caption="Commissions prélevées" status={tableStatus(commissions)} rows={commissions.data?.data ?? []} rowKey={(c) => `${c.subOrder}-${c.item}-${c.at}-${c.type}`}
                page={commPage} totalPages={commissions.data ? pages(commissions.data) : 1} onPageChange={setCommPage} emptyTitle="Aucune commission" onRetry={() => void commissions.reload()}
                columns={[
                  { key: 'order', header: 'Commande', cell: (c) => <span>{c.subOrder}<span className="block text-xs text-muted">{c.quantity} × {c.item}</span></span> },
                  { key: 'base', header: 'Base', align: 'right', cell: (c) => fcfa(c.base) },
                  { key: 'rate', header: 'Taux', align: 'right', cell: (c) => `${c.ratePercent} %` },
                  { key: 'comm', header: 'Commission', align: 'right', cell: (c) => fcfa(c.commission) },
                  { key: 'net', header: 'Net vendeur', align: 'right', cell: (c) => fcfa(c.sellerNet) },
                  { key: 'at', header: 'Date', cell: (c) => dateShort(c.at) },
                ]} />
            </TabsContent>
            <TabsContent value="retenues" className="pt-6">
              <DataTable caption="Retenues sur mes fonds" status={tableStatus(holds)} rows={holds.data ?? []} rowKey={(h) => h.id} emptyTitle="Aucune retenue" onRetry={() => void holds.reload()}
                columns={[
                  { key: 'order', header: 'Commande', cell: (h) => <span>{h.subOrder ?? '—'}<span className="block text-xs text-muted">{h.item}</span></span> },
                  { key: 'amount', header: 'Montant', align: 'right', cell: (h) => fcfa(h.amount) },
                  { key: 'reason', header: 'Motif', cell: (h) => h.reasonText },
                  { key: 'status', header: 'Statut', cell: (h) => <StatusPill map={HOLD_STATUS} status={h.status} /> },
                  { key: 'at', header: 'Depuis', cell: (h) => dateShort(h.createdAt) },
                ]} />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </Loaded>
  );
}
