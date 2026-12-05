'use client';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, DataTable, Input, Label } from '@yianen/ui';
import { ActionDialog, CONFIG_STATUS, dateShort, Details, errorMessage, fcfa, FilterChips, Section, StatusPill, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { tableStatus, type CategoryNode, type CommissionRule } from '@/lib/types';

const TYPES: Record<string, string> = { PRODUCT: 'Produit', SELLER_CATEGORY: 'Vendeur × catégorie', CATEGORY: 'Catégorie', DEFAULT: 'Par défaut' };
const flatten = (n: CategoryNode[], d = 0): { value: string; label: string }[] => n.flatMap((c) => [{ value: c.id, label: `${'— '.repeat(d)}${c.name}` }, ...flatten(c.children, d + 1)]);
const nowLocal = () => new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16);
const target = (r: CommissionRule) => r.product?.title ?? [r.seller?.legalName ?? r.seller?.id, r.category?.name].filter(Boolean).join(' × ') ?? '—';

function Simulator() {
  const { api } = useAuth();
  const [productId, setProductId] = useState('');
  const [result, setResult] = useState<{ rule: { id: string; ruleType: string; ratePercent: string; version: number } | null; example: { price: string; commission: string; sellerNet: string } | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const run = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true); setError(null);
    try { setResult(await api(`/admin/commission-rules/simulate?productId=${encodeURIComponent(productId.trim())}`)); } catch (err) { setResult(null); setError(errorMessage(err)); } finally { setPending(false); }
  };
  return (
    <Card className="flex flex-col gap-3 p-5">
      <form onSubmit={run} className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-72 flex-1 flex-col gap-1.5"><Label htmlFor="sim-product">Identifiant du produit</Label><Input id="sim-product" value={productId} onChange={(e) => setProductId(e.target.value)} /></div>
        <Button type="submit" variant="secondary" loading={pending} disabled={productId.trim().length !== 26}>Simuler</Button>
      </form>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {result ? (result.rule && result.example ? (
        <Details items={[['Règle appliquée', `${TYPES[result.rule.ruleType]} v${result.rule.version}`], ['Taux', `${result.rule.ratePercent} %`], ['Prix', fcfa(result.example.price)], ['Commission', fcfa(result.example.commission)], ['Net vendeur', fcfa(result.example.sellerNet)]]} />
      ) : <Alert tone="warning">Aucune règle applicable : la commande de ce produit serait refusée tant qu’aucune règle n’est en vigueur.</Alert>) : null}
    </Card>
  );
}

function Rules() {
  const { api, can } = useAuth();
  const [status, setStatus] = useState('');
  const res = useResource<CommissionRule[]>('/admin/commission-rules');
  const categories = useResource<CategoryNode[]>('/public/categories');
  const rows = (res.data ?? []).filter((r) => !status || r.status === status);
  const active = (res.data ?? []).filter((r) => r.status === 'ACTIVE');
  return (
    <div className="flex flex-col gap-8">
      <Section title="Règles de commission" description="Taux en pourcentage, versionnés. Toute règle est proposée puis approuvée par une autre personne ; jamais rétroactive. Les commandes passées gardent le taux figé."
        actions={can('commission_rules:write') ? (
          <ActionDialog label="Proposer une règle" variant="primary" title="Nouvelle règle (ou nouvelle version)" confirmLabel="Proposer" success="Règle proposée : en attente d’approbation"
            fields={[
              { name: 'ruleType', label: 'Portée', type: 'select', required: true, options: Object.entries(TYPES).map(([value, label]) => ({ value, label })) },
              { name: 'categoryId', label: 'Catégorie (catégorie, vendeur × catégorie)', type: 'select', options: [{ value: '', label: '—' }, ...flatten(categories.data ?? [])] },
              { name: 'sellerId', label: 'Identifiant vendeur (vendeur × catégorie)' },
              { name: 'productId', label: 'Identifiant produit (produit)' },
              { name: 'ratePercent', label: 'Taux (%)', required: true, inputMode: 'decimal' },
              { name: 'validFrom', label: 'En vigueur à partir du (heure d’Abidjan)', type: 'datetime-local', required: true, defaultValue: nowLocal() },
              { name: 'supersedes', label: 'Remplace la règle (nouvelle version)', type: 'select', options: [{ value: '', label: 'Aucune' }, ...active.map((r) => ({ value: r.id, label: `${TYPES[r.ruleType]} · ${target(r)} · ${r.ratePercent} % (v${r.version})` }))] },
              { name: 'note', label: 'Justification', type: 'textarea', required: true, minLength: 3 },
            ]}
            onSubmit={async (v) => { await api('/admin/commission-rules', { method: 'POST', body: { ...v, validFrom: `${v.validFrom}:00Z` } }); await res.reload(); }} />
        ) : null}>
        <FilterChips label="Filtrer les règles" value={status} onChange={setStatus} options={[{ value: '', label: 'Toutes' }, ...Object.entries(CONFIG_STATUS).filter(([k]) => k !== 'DRAFT').map(([value, [label]]) => ({ value, label }))]} />
        <DataTable caption="Règles de commission" status={tableStatus(res)} onRetry={() => void res.reload()} rows={rows} rowKey={(r) => r.id} emptyTitle="Aucune règle"
          columns={[
            { key: 't', header: 'Portée', cell: (r) => <span>{TYPES[r.ruleType] ?? r.ruleType}<span className="block text-xs text-muted">{target(r) || 'Toute la plateforme'}</span></span> },
            { key: 'r', header: 'Taux', align: 'right', cell: (r) => `${r.ratePercent} %` },
            { key: 'v', header: 'Version', align: 'right', cell: (r) => r.version },
            { key: 'p', header: 'Période', cell: (r) => `${dateShort(r.validFrom)} → ${r.validTo ? dateShort(r.validTo) : '…'}` },
            { key: 's', header: 'Statut', cell: (r) => <div className="flex flex-col gap-1"><StatusPill map={CONFIG_STATUS} status={r.status} />{r.note ? <span className="max-w-64 text-xs text-muted">{r.note}</span> : null}</div> },
            { key: 'a', header: 'Actions', align: 'right', cell: (r) => (
              <div className="flex flex-wrap justify-end gap-1">
                {r.status === 'PENDING_APPROVAL' && can('commission_rules:approve') ? (
                  <>
                    <ActionDialog label="Approuver" variant="primary" title="Approuver la règle" confirmLabel="Approuver" success="Règle approuvée" description="Vous ne pouvez pas approuver une règle que vous avez proposée."
                      onSubmit={async () => { await api(`/admin/commission-rules/${r.id}/approve`, { method: 'POST' }); await res.reload(); }} />
                    <ActionDialog label="Refuser" variant="ghost" destructive title="Refuser la proposition" confirmLabel="Refuser" success="Proposition refusée"
                      fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
                      onSubmit={async (v) => { await api(`/admin/commission-rules/${r.id}/reject`, { method: 'POST', body: v }); await res.reload(); }} />
                  </>
                ) : null}
                {r.status === 'ACTIVE' && !r.validTo && can('commission_rules:approve') ? (
                  <ActionDialog label="Mettre fin" variant="ghost" destructive title="Mettre fin à la règle maintenant" confirmLabel="Mettre fin" success="Règle terminée"
                    fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
                    onSubmit={async (v) => { await api(`/admin/commission-rules/${r.id}/end`, { method: 'POST', body: v }); await res.reload(); }} />
                ) : null}
              </div>
            ) },
          ]} />
      </Section>
      <Section title="Simulateur" description="Règle qui s’appliquerait aujourd’hui à un produit, avec un exemple de calcul sur son prix."><Simulator /></Section>
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="commission_rules:read"><Rules /></RequirePermission>;
}
