'use client';
import { useState } from 'react';
import { Alert, Button, Card, DataTable, Input, Label } from '@yianen/ui';
import { ActionDialog, COURIER_STATUS, errorMessage, Section, StatusPill, useAuth, useResource } from '@yianen/web';
import { tableStatus, type Courier, type Hub, type Zone } from '@/lib/types';

/** Un livreur est un compte existant (téléphone vérifié) auquel on attribue le rôle et des zones. */
function AddCourier({ zones, onDone }: { zones: Zone[]; onDone: () => Promise<void> }) {
  const { api } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [found, setFound] = useState<{ userId: string; name: string; phone: string | null; phoneVerified: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const lookup = async () => {
    setPending(true); setError(null); setFound(null);
    try { setFound(await api(`/admin/logistics/couriers/candidate?identifier=${encodeURIComponent(identifier.trim())}`)); } catch (e) { setError(errorMessage(e)); } finally { setPending(false); }
  };
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-64 flex-1 flex-col gap-1.5"><Label htmlFor="courier-id">Téléphone ou e-mail du compte</Label><Input id="courier-id" value={identifier} onChange={(e) => setIdentifier(e.target.value)} /></div>
        <Button variant="secondary" onClick={lookup} loading={pending} disabled={identifier.trim().length < 3}>Rechercher</Button>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {found ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="flex-1"><strong>{found.name || 'Sans nom'}</strong> · {found.phone ?? 'pas de téléphone'} {found.phoneVerified ? '(vérifié)' : '(non vérifié)'}</span>
          <ActionDialog label="En faire un livreur" variant="primary" title={`Nouveau livreur : ${found.name}`} confirmLabel="Enregistrer" success="Livreur enregistré"
            fields={[
              { name: 'type', label: 'Statut', type: 'select', required: true, options: [{ value: 'EMPLOYEE', label: 'Salarié' }, { value: 'FREELANCE', label: 'Indépendant' }, { value: 'PARTNER', label: 'Partenaire' }] },
              { name: 'vehicle', label: 'Véhicule (facultatif)', placeholder: 'Moto, tricycle…' },
              { name: 'zone', label: 'Zone principale', type: 'select', required: true, options: zones.map((z) => ({ value: z.code, label: `${z.code} — ${z.name}` })) },
            ]}
            onSubmit={async (v) => { await api('/admin/logistics/couriers', { method: 'POST', body: { userId: found.userId, type: v.type, vehicle: v.vehicle, zoneCodes: [v.zone] } }); setFound(null); setIdentifier(''); await onDone(); }} />
        </div>
      ) : null}
    </Card>
  );
}

export function Couriers() {
  const { api } = useAuth();
  const res = useResource<Courier[]>('/admin/logistics/couriers');
  const zones = useResource<Zone[]>('/admin/delivery/zones');
  const hubs = useResource<Hub[]>('/admin/logistics/hubs');
  return (
    <div className="flex flex-col gap-8">
      <Section title="Livreurs">
        <AddCourier zones={zones.data ?? []} onDone={res.reload} />
        <DataTable caption="Livreurs" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(c) => c.userId} emptyTitle="Aucun livreur"
          columns={[
            { key: 'n', header: 'Livreur', cell: (c) => <span>{c.name}<span className="block text-xs text-muted">{c.phone}</span></span> },
            { key: 't', header: 'Type', cell: (c) => ({ EMPLOYEE: 'Salarié', FREELANCE: 'Indépendant', PARTNER: 'Partenaire' })[c.type] ?? c.type },
            { key: 'z', header: 'Zones', cell: (c) => c.zones.join(', ') },
            { key: 'v', header: 'Véhicule', cell: (c) => c.vehicle ?? '—' },
            { key: 's', header: 'Statut', cell: (c) => <StatusPill map={COURIER_STATUS} status={c.status} /> },
            { key: 'a', header: 'Action', align: 'right', cell: (c) => (
              <ActionDialog label="Changer le statut" title={`Statut de ${c.name}`} confirmLabel="Enregistrer" success="Statut mis à jour"
                fields={[
                  { name: 'status', label: 'Statut', type: 'select', required: true, defaultValue: c.status, options: Object.entries(COURIER_STATUS).map(([value, [label]]) => ({ value, label })) },
                  { name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 },
                ]}
                onSubmit={async (v) => { await api(`/admin/logistics/couriers/${c.userId}`, { method: 'PATCH', body: v }); await res.reload(); }} />
            ) },
          ]} />
      </Section>
      <Section title="Hubs" actions={
        <ActionDialog label="Déclarer un hub" variant="primary" title="Nouveau hub" confirmLabel="Enregistrer" success="Hub déclaré"
          fields={[
            { name: 'code', label: 'Code (majuscules)', required: true, placeholder: 'HUB-ABJ-SUD' },
            { name: 'name', label: 'Nom', required: true },
            { name: 'locationId', label: 'Commune', type: 'select', required: true, options: (zones.data ?? []).flatMap((z) => z.locations.map((l) => ({ value: l.id, label: `${l.name} (${z.code})` }))) },
            { name: 'address', label: 'Adresse', required: true, minLength: 5 },
          ]}
          onSubmit={async (v) => { await api('/admin/logistics/hubs', { method: 'POST', body: v }); await hubs.reload(); }} />
      }>
        <DataTable caption="Hubs" status={tableStatus(hubs)} onRetry={() => void hubs.reload()} rows={hubs.data ?? []} rowKey={(h) => h.code} emptyTitle="Aucun hub"
          columns={[
            { key: 'c', header: 'Code', cell: (h) => h.code }, { key: 'n', header: 'Nom', cell: (h) => h.name },
            { key: 'l', header: 'Adresse', cell: (h) => `${h.address}, ${h.location}` }, { key: 'a', header: 'Actif', cell: (h) => (h.isActive ? 'Oui' : 'Non') },
          ]} />
      </Section>
    </div>
  );
}
