'use client';
import { useState } from 'react';
import { DataTable } from '@yianen/ui';
import { ActionDialog, dateShort, FilterChips, PICKUP_STATUS, qs, StatusPill, SUB_ORDER_STATUS, useAuth, useResource } from '@yianen/web';
import { tableStatus, type PickupRow } from '@/lib/types';

const FILTERS = ['REQUESTED', 'SCHEDULED', 'ASSIGNED', 'PICKED_UP', 'FAILED'].map((s) => ({ value: s, label: PICKUP_STATUS[s]![0] }));
/** Valeur par défaut d'un champ datetime-local : demain à l'heure indiquée (heure d'Abidjan = UTC). */
const tomorrowAt = (h: number) => { const d = new Date(Date.now() + 86_400_000); d.setUTCHours(h, 0, 0, 0); return d.toISOString().slice(0, 16); };

export function Pickups() {
  const { api } = useAuth();
  const [status, setStatus] = useState('REQUESTED');
  const res = useResource<PickupRow[]>(`/admin/logistics/pickups${qs({ status })}`);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer les collectes" value={status} onChange={setStatus} options={FILTERS} />
      <DataTable caption="Collectes chez les vendeurs" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(p) => p.id} emptyTitle="Aucune collecte"
        columns={[
          { key: 'so', header: 'Sous-commande', cell: (p) => <span className="font-semibold">{p.subOrder.number}<span className="block"><StatusPill map={SUB_ORDER_STATUS} status={p.subOrder.status} /></span></span> },
          { key: 'addr', header: 'Adresse', cell: (p) => <span>{p.address.store}<span className="block text-xs text-muted">{p.address.street}{p.address.landmark ? ` (${p.address.landmark})` : ''}, {p.address.location} — {p.address.zone}</span></span> },
          { key: 'items', header: 'Articles', cell: (p) => p.items.map((i) => `${i.quantity} × ${i.title}`).join(', ') },
          { key: 'status', header: 'Collecte', cell: (p) => <StatusPill map={PICKUP_STATUS} status={p.status} /> },
          { key: 'win', header: 'Créneau', cell: (p) => (p.windowStart ? `${dateShort(p.windowStart)} → ${dateShort(p.windowEnd)}` : '—') },
          { key: 'act', header: 'Action', align: 'right', cell: (p) => (['REQUESTED', 'SCHEDULED'].includes(p.status) ? (
            <ActionDialog label={p.status === 'REQUESTED' ? 'Planifier' : 'Replanifier'} title={`Créneau de collecte — ${p.subOrder.number}`} confirmLabel="Enregistrer" success="Créneau enregistré (visible par le vendeur)"
              description="Heure d’Abidjan (GMT). 12 heures maximum."
              fields={[
                { name: 'windowStart', label: 'Début', type: 'datetime-local', required: true, defaultValue: tomorrowAt(9) },
                { name: 'windowEnd', label: 'Fin', type: 'datetime-local', required: true, defaultValue: tomorrowAt(12) },
              ]}
              onSubmit={async (v) => { await api(`/admin/logistics/pickups/${p.id}/schedule`, { method: 'POST', body: { windowStart: `${v.windowStart}:00Z`, windowEnd: `${v.windowEnd}:00Z` } }); await res.reload(); }} />
          ) : null) },
        ]} />
    </div>
  );
}
