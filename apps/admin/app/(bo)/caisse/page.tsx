'use client';
import { useMemo, useState } from 'react';
import { Alert, Button, Card, Checkbox, DataTable, Input, Label, toast } from '@yianen/ui';
import { ActionDialog, CASH_STATUS, dateShort, errorMessage, fcfa, FilterChips, qs, Section, SelectField, StatusPill, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { tableStatus, type CashRow, type Courier } from '@/lib/types';

const FILTERS = ['COLLECTED', 'REMITTED', 'DISCREPANCY', 'RECONCILED'].map((s) => ({ value: s, label: CASH_STATUS[s]![0] }));

/** Remise de caisse : le montant compté est saisi encaissement par encaissement (aucun total « par défaut » validé à l'aveugle). */
function Remit({ couriers, onDone }: { couriers: Courier[]; onDone: () => Promise<void> }) {
  const { api } = useAuth();
  const [courierId, setCourierId] = useState('');
  const pending = useResource<CashRow[]>(courierId ? `/admin/logistics/cash${qs({ status: 'COLLECTED', courierId })}` : null);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = courierId ? pending.data ?? [] : [];
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ discrepancies?: number }>('/admin/logistics/cash/remit', { method: 'POST', body: { courierId, reference, collections: rows.filter((c) => counted[c.id] !== undefined && counted[c.id] !== '').map((c) => ({ id: c.id, amountRemitted: counted[c.id] })) } });
      toast.success(r.discrepancies ? `Remise enregistrée avec ${r.discrepancies} écart(s)` : 'Remise enregistrée');
      setCounted({}); setReference('');
      await Promise.all([pending.reload(), onDone()]);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Livreur" value={courierId} onChange={(e) => { setCourierId(e.target.value); setCounted({}); }} placeholder="Choisir…" options={couriers.map((c) => ({ value: c.userId, label: `${c.name} · ${c.phone ?? ''}` }))} />
        <div className="flex flex-col gap-1.5"><Label htmlFor="remit-ref">Référence de la remise (bordereau)</Label><Input id="remit-ref" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
      </div>
      {courierId && rows.length === 0 && pending.data ? <p className="text-sm text-muted">Aucun encaissement en attente de remise pour ce livreur.</p> : null}
      {rows.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center gap-3 text-sm">
          <span className="flex-1">{c.order} · {c.trackingNumber} · encaissé {fcfa(c.collected)} le {dateShort(c.collectedAt)}</span>
          <Label htmlFor={`counted-${c.id}`} className="sr-only">Montant compté pour {c.trackingNumber}</Label>
          <Input id={`counted-${c.id}`} className="w-36" inputMode="numeric" placeholder="Compté (FCFA)" value={counted[c.id] ?? ''} onChange={(e) => setCounted((x) => ({ ...x, [c.id]: e.target.value }))} />
        </div>
      ))}
      <div><Button onClick={submit} loading={busy} disabled={!courierId || reference.trim().length < 3 || !rows.some((c) => counted[c.id])}>Enregistrer la remise</Button></div>
    </Card>
  );
}

function Cash() {
  const { api, can } = useAuth();
  const [status, setStatus] = useState('COLLECTED');
  const [selected, setSelected] = useState<string[]>([]);
  const res = useResource<CashRow[]>(`/admin/logistics/cash${qs({ status })}`);
  const couriers = useResource<Courier[]>('/admin/logistics/couriers');
  const names = useMemo(() => Object.fromEntries((couriers.data ?? []).map((c) => [c.userId, c.name])), [couriers.data]);
  const total = (res.data ?? []).reduce((a, c) => a + Number(c.collected), 0);
  return (
    <div className="flex flex-col gap-8">
      <Section title="Remise de caisse au hub" description="Comptez les espèces de chaque livraison. Un écart est signalé à la finance."><Remit couriers={couriers.data ?? []} onDone={res.reload} /></Section>
      <Section title="Encaissements" description={res.data ? `${res.data.length} ligne(s) · ${fcfa(total)} encaissés` : undefined}
        actions={status === 'REMITTED' && can('reconciliations:write') ? (
          <ActionDialog label={`Rapprocher (${selected.length})`} variant="primary" disabled={!selected.length} title="Rapprocher les remises conformes" confirmLabel="Rapprocher" success="Remises rapprochées : paiements constatés en comptabilité"
            description="Les commandes concernées sont considérées comme payées (écriture au grand livre)." onSubmit={async () => { await api('/admin/finance/cod/reconcile', { method: 'POST', body: { collectionIds: selected } }); setSelected([]); await res.reload(); }} />
        ) : null}>
        <FilterChips label="Filtrer les encaissements" value={status} onChange={(v) => { setStatus(v); setSelected([]); }} options={FILTERS} />
        {status === 'DISCREPANCY' ? <Alert tone="warning">Écart entre montant encaissé et montant remis : régularisez (recouvré) ou passez en perte, avec un motif.</Alert> : null}
        <DataTable caption="Encaissements à la livraison" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(c) => c.id} emptyTitle="Aucun encaissement"
          columns={[
            ...(status === 'REMITTED' ? [{ key: 'sel', header: 'Choisir', cell: (c: CashRow) => <Checkbox aria-label={`Sélectionner ${c.trackingNumber}`} checked={selected.includes(c.id)} onCheckedChange={(v) => setSelected((l) => (v === true ? [...l, c.id] : l.filter((x) => x !== c.id)))} /> }] : []),
            { key: 'o', header: 'Commande', cell: (c) => <span>{c.order}<span className="block text-xs text-muted">{c.trackingNumber}</span></span> },
            { key: 'cr', header: 'Livreur', cell: (c) => names[c.courier] ?? c.courier },
            { key: 'col', header: 'Encaissé', align: 'right', cell: (c) => fcfa(c.collected) },
            { key: 'rem', header: 'Remis', align: 'right', cell: (c) => (c.remitted ? fcfa(c.remitted) : '—') },
            { key: 's', header: 'Statut', cell: (c) => <StatusPill map={CASH_STATUS} status={c.status} /> },
            { key: 'at', header: 'Le', cell: (c) => dateShort(c.collectedAt) },
            { key: 'a', header: 'Action', align: 'right', cell: (c) => (c.status === 'DISCREPANCY' && can('reconciliations:write') ? (
              <ActionDialog label="Traiter l’écart" title={`Écart de ${fcfa(Number(c.collected) - Number(c.remitted ?? 0))}`} confirmLabel="Valider" success="Écart traité"
                fields={[
                  { name: 'decision', label: 'Décision', type: 'select', required: true, options: [{ value: 'RECOVERED', label: 'Recouvré auprès du livreur' }, { value: 'WRITE_OFF', label: 'Passé en perte' }] },
                  { name: 'note', label: 'Motif', type: 'textarea', required: true, minLength: 5 },
                ]}
                onSubmit={async (v) => { await api(`/admin/finance/cod/${c.id}/resolve`, { method: 'POST', body: v }); await res.reload(); }} />
            ) : c.note ? <span className="text-xs text-muted">{c.note}</span> : null) },
          ]} />
      </Section>
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="cod:remit"><Cash /></RequirePermission>;
}
