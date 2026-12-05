'use client';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card, Checkbox, DataTable, Input, Label, toast } from '@yianen/ui';
import { AsyncButton, errorMessage, qs, ROUTE_STATUS, Section, SelectField, StatusPill, todayAbidjan, useAuth, useResource } from '@yianen/web';
import { tableStatus, type Courier, type PickupRow, type RouteRow, type ShipmentRow } from '@/lib/types';

type Stop = { kind: 'PICKUP' | 'DELIVERY'; id: string; label: string };

/** Planification d'une tournée : arrêts ordonnés (collectes planifiées, envois emballés ou à représenter). */
function Planner({ onCreated }: { onCreated: () => Promise<void> }) {
  const { api } = useAuth();
  const couriers = useResource<Courier[]>('/admin/logistics/couriers');
  const pickups = useResource<PickupRow[]>('/admin/logistics/pickups?status=SCHEDULED');
  const packed = useResource<ShipmentRow[]>('/admin/logistics/shipments?status=PACKED');
  const retry = useResource<ShipmentRow[]>('/admin/logistics/shipments?status=FAILED_ATTEMPT');
  const [date, setDate] = useState(todayAbidjan());
  const [courierId, setCourierId] = useState('');
  const [stops, setStops] = useState<Stop[]>([]);
  const [pending, setPending] = useState(false);
  const candidates: Stop[] = [
    ...(pickups.data ?? []).map((p) => ({ kind: 'PICKUP' as const, id: p.id, label: `Collecte ${p.subOrder.number} — ${p.address.store}, ${p.address.location}` })),
    ...[...(packed.data ?? []), ...(retry.data ?? [])].map((s) => ({ kind: 'DELIVERY' as const, id: s.id, label: `Livraison ${s.trackingNumber} — ${s.destination.location}${s.status === 'FAILED_ATTEMPT' ? ' (nouvelle tentative)' : ''}` })),
  ];
  const toggle = (c: Stop) => setStops((l) => (l.some((x) => x.id === c.id) ? l.filter((x) => x.id !== c.id) : [...l, c]));
  const move = (i: number, d: -1 | 1) => setStops((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; return n; });
  const create = async () => {
    setPending(true);
    try {
      await api('/admin/logistics/routes', { method: 'POST', body: { date, courierId, stops: stops.map(({ kind, id }) => ({ kind, id })) } });
      toast.success('Tournée planifiée : le livreur la voit dans son application');
      setStops([]);
      await Promise.all([pickups.reload(), packed.reload(), retry.reload(), onCreated()]);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="route-date">Date</Label><Input id="route-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <SelectField label="Livreur" value={courierId} onChange={(e) => setCourierId(e.target.value)} placeholder="Choisir…"
          options={(couriers.data ?? []).filter((c) => c.status === 'ACTIVE').map((c) => ({ value: c.userId, label: `${c.name} · ${c.zones.join(', ')}${c.vehicle ? ` · ${c.vehicle}` : ''}` }))} />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Arrêts disponibles</legend>
        {candidates.length === 0 ? <p className="text-sm text-muted">Aucune collecte planifiée ni envoi à livrer.</p> : candidates.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox checked={stops.some((s) => s.id === c.id)} onCheckedChange={() => toggle(c)} />{c.label}</label>
        ))}
      </fieldset>
      {stops.length ? (
        <ol className="flex flex-col gap-1 text-sm" aria-label="Ordre de passage">
          {stops.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 rounded bg-subtle px-3 py-1.5">
              <span className="w-6 font-bold">{i + 1}.</span><span className="flex-1">{s.label}</span>
              <Button variant="ghost" size="sm" aria-label="Monter" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp aria-hidden /></Button>
              <Button variant="ghost" size="sm" aria-label="Descendre" disabled={i === stops.length - 1} onClick={() => move(i, 1)}><ArrowDown aria-hidden /></Button>
              <Button variant="ghost" size="sm" aria-label="Retirer" onClick={() => toggle(s)}><X aria-hidden /></Button>
            </li>
          ))}
        </ol>
      ) : null}
      <div><Button onClick={create} loading={pending} disabled={!courierId || !stops.length}>Planifier la tournée</Button></div>
    </Card>
  );
}

export function Routes() {
  const { api } = useAuth();
  const [date, setDate] = useState(todayAbidjan());
  const res = useResource<RouteRow[]>(`/admin/logistics/routes${qs({ date })}`);
  return (
    <div className="flex flex-col gap-8">
      <Section title="Nouvelle tournée"><Planner onCreated={res.reload} /></Section>
      <Section title="Tournées" actions={<Input type="date" aria-label="Date des tournées" value={date} onChange={(e) => setDate(e.target.value)} />}>
        <Alert tone="info">Le livreur confirme chaque arrêt dans son application (collecte, code de livraison, encaissement).</Alert>
        <DataTable caption="Tournées" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(r) => r.id} emptyTitle="Aucune tournée ce jour"
          columns={[
            { key: 'c', header: 'Livreur', cell: (r) => r.courier.name },
            { key: 's', header: 'Statut', cell: (r) => <StatusPill map={ROUTE_STATUS} status={r.status} /> },
            { key: 'p', header: 'Arrêts', align: 'right', cell: (r) => `${r.done + r.failed} / ${r.stops}` },
            { key: 'f', header: 'Échecs', align: 'right', cell: (r) => r.failed },
            { key: 'a', header: 'Action', align: 'right', cell: (r) => (r.status === 'PLANNED' ? <AsyncButton size="sm" variant="ghost" success="Tournée annulée" onAction={async () => { await api(`/admin/logistics/routes/${r.id}/cancel`, { method: 'POST' }); await res.reload(); }}>Annuler</AsyncButton> : null) },
          ]} />
      </Section>
    </div>
  );
}
