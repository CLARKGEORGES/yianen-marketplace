'use client';
import { useState } from 'react';
import { Button, Card, DataTable, Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@yianen/ui';
import { ActionDialog, dateShort, Details, fcfa, FilterChips, Loaded, qs, SHIPMENT_STATUS, StatusPill, useAuth, useResource } from '@yianen/web';
import { tableStatus, type ShipmentDetail, type ShipmentRow } from '@/lib/types';

const FILTERS = [{ value: '', label: 'Tous' }, ...['PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'FAILED_ATTEMPT', 'RETURNING', 'DELIVERED', 'RETURNED'].map((s) => ({ value: s, label: SHIPMENT_STATUS[s]![0] }))];
const COSTS = [{ value: 'COURIER_FEE', label: 'Rémunération livreur' }, { value: 'FUEL', label: 'Carburant' }, { value: 'PARTNER_CARRIER', label: 'Transporteur partenaire' }, { value: 'PACKAGING', label: 'Emballage' }, { value: 'OTHER', label: 'Autre' }];

function Detail({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const { api } = useAuth();
  const res = useResource<ShipmentDetail>(`/admin/logistics/shipments/${id}`);
  const after = async () => { await res.reload(); await onChanged(); };
  return (
    <Loaded resource={res}>
      {(s) => (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2"><StatusPill map={SHIPMENT_STATUS} status={s.status} /><span className="text-muted">{s.attempts} tentative(s)</span></div>
          <Details items={[
            ['Destination', [s.destination.recipientName, s.destination.phone, s.destination.street, s.destination.location].filter(Boolean).join(' · ')],
            ['À encaisser', fcfa(s.codAmount)], ['Livré le', dateShort(s.deliveredAt)],
            ['Frais facturés (commande)', fcfa(s.orderMargin.fee)], ['Coûts réels (commande)', fcfa(s.orderMargin.costs)], ['Marge logistique', fcfa(s.orderMargin.margin)],
          ]} />
          <Card className="p-4"><h4 className="mb-2 font-bold">Colis</h4>{s.packages.map((p) => <p key={p.label}>{p.label} · {p.weightKg} kg (facturable {p.billableKg} kg) — {p.items.map((i) => `${i.quantity} × ${i.title}`).join(', ')}</p>)}</Card>
          <Card className="p-4"><h4 className="mb-2 font-bold">Suivi</h4><ol className="flex flex-col gap-1">{s.tracking.map((t, i) => <li key={i}><span className="text-muted">{dateShort(t.at)}</span> — {t.label}</li>)}</ol></Card>
          {s.proofs.length ? <Card className="p-4"><h4 className="mb-2 font-bold">Preuves de livraison</h4>{s.proofs.map((p, i) => <p key={i}>{p.type === 'OTP' ? 'Code de livraison' : 'Photo'} · {p.recipientName ?? '—'} · {dateShort(p.at)}</p>)}</Card> : null}
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between"><h4 className="font-bold">Coûts réels</h4>
              <ActionDialog label="Ajouter un coût" title="Coût réel de l’envoi" confirmLabel="Enregistrer" success="Coût enregistré"
                fields={[{ name: 'costType', label: 'Nature', type: 'select', required: true, options: COSTS }, { name: 'amount', label: 'Montant (FCFA)', required: true, inputMode: 'numeric' }, { name: 'supplier', label: 'Fournisseur (facultatif)' }]}
                onSubmit={async (v) => { await api(`/admin/logistics/shipments/${id}/costs`, { method: 'POST', body: v }); await after(); }} />
            </div>
            {s.costs.length ? s.costs.map((c, i) => <p key={i}>{COSTS.find((x) => x.value === c.type)?.label ?? c.type} · {fcfa(c.amount)}{c.supplier ? ` · ${c.supplier}` : ''} · {dateShort(c.at)}</p>) : <p className="text-muted">Aucun coût saisi.</p>}
          </Card>
          <div className="flex flex-wrap gap-2">
            {s.status === 'FAILED_ATTEMPT' ? (
              <ActionDialog label="Renoncer : retour au hub" variant="ghost" destructive title="Renoncer à une nouvelle tentative" confirmLabel="Valider" success="Retour au hub engagé"
                fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
                onSubmit={async (v) => { await api(`/admin/logistics/shipments/${id}/give-up`, { method: 'POST', body: { reason: v.reason } }); await after(); }} />
            ) : null}
            {s.status === 'RETURNING' ? (
              <ActionDialog label="Colis revenu au hub" title="Réception du retour" confirmLabel="Valider" success="Retour réceptionné : articles rendus au vendeur, stock remis"
                description="Les articles sont rendus aux vendeurs et remis en stock." onSubmit={async () => { await api(`/admin/logistics/shipments/${id}/return-received`, { method: 'POST' }); await after(); }} />
            ) : null}
          </div>
        </div>
      )}
    </Loaded>
  );
}

export function Shipments() {
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<ShipmentRow | null>(null);
  const res = useResource<ShipmentRow[]>(`/admin/logistics/shipments${qs({ status })}`);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer les envois" value={status} onChange={setStatus} options={FILTERS} />
      <DataTable caption="Envois" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(s) => s.id} emptyTitle="Aucun envoi"
        columns={[
          { key: 't', header: 'Suivi', cell: (s) => <Button variant="link" onClick={() => setOpen(s)}>{s.trackingNumber}</Button> },
          { key: 'o', header: 'Commande', cell: (s) => s.order },
          { key: 'status', header: 'Statut', cell: (s) => <StatusPill map={SHIPMENT_STATUS} status={s.status} /> },
          { key: 'dest', header: 'Destination', cell: (s) => `${s.destination.location} (${s.destination.zone})` },
          { key: 'cod', header: 'À encaisser', align: 'right', cell: (s) => fcfa(s.codAmount) },
          { key: 'att', header: 'Tentatives', align: 'right', cell: (s) => s.attempts },
        ]} />
      <Dialog open={!!open} onOpenChange={(o) => (!o ? setOpen(null) : undefined)}>
        <DialogContent className="max-w-2xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Envoi {open?.trackingNumber}</DialogTitle></DialogHeader>
          <DialogBody>{open ? <Detail id={open.id} onChanged={res.reload} /> : null}</DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
