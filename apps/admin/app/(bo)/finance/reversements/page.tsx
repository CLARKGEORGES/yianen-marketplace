'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Alert, DataTable, Tabs, TabsContent, TabsList, TabsTrigger } from '@yianen/ui';
import { ActionDialog, AsyncButton, dateShort, fcfa, FilterChips, HOLD_STATUS, PAYMENT_LABELS, PAYOUT_STATUS, qs, Section, StatusPill, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { pages, tableStatus, type HoldRow, type Paged, type PayoutMethod, type PayoutRow } from '@/lib/types';

const FILTERS = ['REQUESTED', 'PREPARED', 'APPROVED', 'PAID', 'FAILED', 'CANCELLED'].map((s) => ({ value: s, label: PAYOUT_STATUS[s]![0] }));
const SOURCES = [{ value: '1300-BANK', label: 'Banque YIANEN' }, { value: '1100-PSP-CINETPAY', label: 'Compte CinetPay' }, { value: '1100-PSP-PAYDUNYA', label: 'Compte PayDunya' }];

/**
 * Reversements en mode MANUAL_CONTROLLED : préparation, approbation par une autre personne, exécution chez l'opérateur
 * HORS plateforme, puis constat avec la référence de l'opérateur (écriture comptable). Aucun envoi automatique.
 */
function Payouts() {
  const { api, can } = useAuth();
  const [status, setStatus] = useState('REQUESTED');
  const [page, setPage] = useState(1);
  const res = useResource<Paged<PayoutRow>>(`/admin/payouts${qs({ status, page })}`);
  const act = (id: string, step: string, body?: unknown) => async () => { await api(`/admin/payouts/${id}/${step}`, { method: 'POST', body }); await res.reload(); };
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info">Exécution manuelle contrôlée : effectuez le virement ou l’envoi Mobile Money chez l’opérateur, puis constatez-le ici avec sa référence. La plateforme n’envoie jamais d’argent d’elle-même.</Alert>
      <FilterChips label="Filtrer les reversements" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={FILTERS} />
      <DataTable caption="Reversements" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data?.data ?? []} rowKey={(p) => p.id}
        page={page} totalPages={res.data ? pages(res.data) : 1} onPageChange={setPage} emptyTitle="Aucun reversement"
        columns={[
          { key: 's', header: 'Vendeur', cell: (p) => p.seller.store ?? p.seller.id },
          { key: 'a', header: 'Montant', align: 'right', cell: (p) => fcfa(p.amount) },
          { key: 'm', header: 'Vers', cell: (p) => (p.method ? <span>{PAYMENT_LABELS[p.method.method] ?? p.method.method} {p.method.accountMasked}<span className="block text-xs text-muted">{p.method.accountHolder}</span></span> : '—') },
          { key: 'st', header: 'Statut', cell: (p) => <div className="flex flex-col gap-1"><StatusPill map={PAYOUT_STATUS} status={p.status} />{p.failureReason ? <span className="text-xs text-danger">{p.failureReason}</span> : null}{p.operatorReference ? <span className="text-xs text-muted">Réf. {p.operatorReference}</span> : null}</div> },
          { key: 'd', header: 'Demandé le', cell: (p) => dateShort(p.createdAt) },
          { key: 'x', header: 'Actions', align: 'right', cell: (p) => (
            <div className="flex flex-wrap justify-end gap-1">
              {p.status === 'REQUESTED' && can('payouts:prepare') ? <AsyncButton size="sm" success="Reversement préparé (solde et moyen contrôlés)" onAction={act(p.id, 'prepare')}>Préparer</AsyncButton> : null}
              {p.status === 'PREPARED' && can('payouts:approve') ? <AsyncButton size="sm" success="Reversement approuvé" onAction={act(p.id, 'approve')}>Approuver</AsyncButton> : null}
              {p.status === 'APPROVED' && can('payouts:execute') ? (
                <ActionDialog label="Constater le paiement" variant="primary" title={`Paiement de ${fcfa(p.amount)} effectué`} confirmLabel="Constater" success="Paiement constaté et comptabilisé"
                  description="À faire uniquement après l’exécution réelle chez l’opérateur."
                  fields={[{ name: 'operatorReference', label: 'Référence de l’opérateur', required: true, minLength: 3 }, { name: 'sourceAccount', label: 'Compte débité', type: 'select', required: true, options: SOURCES }]}
                  onSubmit={async (v) => act(p.id, 'mark-paid', v)()} />
              ) : null}
              {['REQUESTED', 'PREPARED', 'APPROVED'].includes(p.status) && can('payouts:prepare') ? (
                <ActionDialog label="Échec / refus" variant="ghost" destructive title="Marquer en échec" confirmLabel="Valider" success="Reversement en échec : fonds rendus au disponible du vendeur"
                  fields={[{ name: 'reason', label: 'Motif (communiqué au vendeur)', type: 'textarea', required: true, minLength: 5 }]} onSubmit={async (v) => act(p.id, 'fail', v)()} />
              ) : null}
            </div>
          ) },
        ]} />
    </div>
  );
}

function Methods() {
  const { api, can } = useAuth();
  const res = useResource<PayoutMethod[]>('/admin/payout-methods/pending');
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">Vérifiez que le titulaire du compte correspond au vendeur avant de valider. L’affichage du numéro complet est journalisé.</p>
      <DataTable caption="Moyens de reversement à vérifier" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(m) => m.id} emptyTitle="Rien à vérifier"
        columns={[
          { key: 's', header: 'Vendeur', cell: (m) => <span>{m.seller?.store ?? '—'}<span className="block text-xs text-muted">{m.seller?.legalName}</span></span> },
          { key: 't', header: 'Type', cell: (m) => PAYMENT_LABELS[m.method] ?? m.method },
          { key: 'h', header: 'Titulaire', cell: (m) => m.accountHolder },
          { key: 'n', header: 'Compte', cell: (m) => <span>{revealed[m.id] ?? m.accountMasked}{m.bankName ? <span className="block text-xs text-muted">{m.bankName}</span> : null}</span> },
          { key: 'a', header: 'Actions', align: 'right', cell: (m) => (
            <div className="flex flex-wrap justify-end gap-1">
              {!revealed[m.id] ? <AsyncButton size="sm" variant="secondary" onAction={async () => { const r = await api<{ accountIdentifier: string }>(`/admin/payout-methods/${m.id}/reveal`, { method: 'POST' }); setRevealed((x) => ({ ...x, [m.id]: r.accountIdentifier })); }}>Afficher</AsyncButton> : null}
              {can('payouts:approve') ? <AsyncButton size="sm" success="Moyen validé" onAction={async () => { await api(`/admin/payout-methods/${m.id}/verify`, { method: 'POST' }); await res.reload(); }}>Valider</AsyncButton> : null}
            </div>
          ) },
        ]} />
    </div>
  );
}

function Holds() {
  const { api, can } = useAuth();
  const [status, setStatus] = useState('ACTIVE');
  const res = useResource<HoldRow[]>(`/admin/finance/holds${qs({ status })}`);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips label="Filtrer les retenues" value={status} onChange={setStatus} options={Object.entries(HOLD_STATUS).map(([value, [label]]) => ({ value, label }))} />
        {can('holds:create') ? (
          <ActionDialog label="Bloquer des fonds" variant="primary" title="Nouvelle retenue" confirmLabel="Bloquer" success="Retenue créée"
            description="Identifiant de la ligne de commande : visible dans le détail de la commande. Limité au net vendeur de la ligne."
            fields={[
              { name: 'orderItemId', label: 'Identifiant de la ligne de commande', required: true },
              { name: 'amount', label: 'Montant (FCFA)', required: true, inputMode: 'numeric' },
              { name: 'reasonType', label: 'Nature', type: 'select', required: true, options: [{ value: 'DISPUTE', label: 'Litige' }, { value: 'RETURN', label: 'Retour' }, { value: 'FRAUD', label: 'Suspicion de fraude' }, { value: 'UNRECONCILED', label: 'Encaissement non rapproché' }, { value: 'OTHER', label: 'Autre' }] },
              { name: 'reasonText', label: 'Motif', type: 'textarea', required: true, minLength: 5 },
            ]}
            onSubmit={async (v) => { await api('/admin/finance/holds', { method: 'POST', body: v }); await res.reload(); }} />
        ) : null}
      </div>
      <DataTable caption="Retenues" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(h) => h.id} emptyTitle="Aucune retenue"
        columns={[
          { key: 'r', header: 'Motif', cell: (h) => h.reasonText },
          { key: 'a', header: 'Montant', align: 'right', cell: (h) => fcfa(h.amount) },
          { key: 's', header: 'Statut', cell: (h) => <div className="flex flex-col gap-1"><StatusPill map={HOLD_STATUS} status={h.status} />{h.releaseReason ? <span className="text-xs text-muted">{h.releaseReason}</span> : null}</div> },
          { key: 'd', header: 'Depuis', cell: (h) => dateShort(h.createdAt) },
          { key: 'x', header: 'Action', align: 'right', cell: (h) => (h.status === 'ACTIVE' && can('holds:release') ? (
            <ActionDialog label="Lever" title="Lever la retenue" confirmLabel="Lever" success="Retenue levée : fonds rendus disponibles"
              fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
              onSubmit={async (v) => { await api(`/admin/finance/holds/${h.id}/release`, { method: 'POST', body: v }); await res.reload(); }} />
          ) : null) },
        ]} />
    </div>
  );
}

function Finance() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = ['reversements', 'moyens', 'retenues'].find((t) => t === sp.get('onglet')) ?? 'reversements';
  return (
    <Tabs value={tab} onValueChange={(v) => router.replace(`/finance/reversements?onglet=${v}`)}>
      <TabsList><TabsTrigger value="reversements">Reversements</TabsTrigger><TabsTrigger value="moyens">Moyens à vérifier</TabsTrigger><TabsTrigger value="retenues">Retenues</TabsTrigger></TabsList>
      <TabsContent value="reversements" className="pt-6"><Payouts /></TabsContent>
      <TabsContent value="moyens" className="pt-6"><Methods /></TabsContent>
      <TabsContent value="retenues" className="pt-6"><Section title="Fonds bloqués"><Holds /></Section></TabsContent>
    </Tabs>
  );
}

export default function Page() {
  return <RequirePermission perm="payouts:read"><Suspense><Finance /></Suspense></RequirePermission>;
}
