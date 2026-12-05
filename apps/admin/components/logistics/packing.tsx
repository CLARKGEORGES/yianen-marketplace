'use client';
import { Card, EmptyState } from '@yianen/ui';
import { ActionDialog, Loaded, useAuth, useResource } from '@yianen/web';
import type { Hub, ReadyToPack } from '@/lib/types';

/** Emballage : un colis par envoi, contenant toutes les lignes contrôlées de la commande (poids et dimensions mesurés au hub). */
export function Packing() {
  const { api } = useAuth();
  const res = useResource<ReadyToPack[]>('/admin/logistics/ready-to-pack');
  const hubs = useResource<Hub[]>('/admin/logistics/hubs');
  const hubOptions = (hubs.data ?? []).filter((h) => h.isActive).map((h) => ({ value: h.code, label: `${h.name} (${h.code})` }));
  return (
    <Loaded resource={res}>
      {(orders) => orders.length === 0 ? <EmptyState title="Aucune commande à emballer" /> : (
        <div className="flex flex-col gap-4">
          {orders.map((o) => {
            const items = o.subOrders.flatMap((s) => s.items);
            const weight = items.reduce((a, i) => a + Number(i.weightKg) * i.quantity, 0);
            return (
              <Card key={o.orderId} className="flex flex-col gap-3 p-5 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="flex-1 text-base font-bold">Commande {o.number}</h3>
                  {o.waitingFor ? <span className="text-accent-800">{o.waitingFor} boutique(s) encore attendue(s)</span> : <span className="text-success">Complète</span>}
                  <ActionDialog label="Emballer" variant="primary" title={`Emballer ${o.number}`} confirmLabel="Créer l’envoi" success="Envoi créé : étiquette et numéro de suivi générés"
                    description={o.waitingFor ? 'Des boutiques ne sont pas encore arrivées : choisissez « oui » pour expédier sans les attendre (la consolidation est abandonnée pour cet envoi).' : 'Toutes les boutiques de la commande sont présentes.'}
                    fields={[
                      { name: 'hubCode', label: 'Hub', type: 'select', required: true, options: hubOptions },
                      { name: 'weightKg', label: 'Poids réel du colis (kg)', required: true, inputMode: 'decimal', defaultValue: weight ? weight.toFixed(2) : '' },
                      { name: 'lengthCm', label: 'Longueur (cm)', required: true, inputMode: 'decimal' },
                      { name: 'widthCm', label: 'Largeur (cm)', required: true, inputMode: 'decimal' },
                      { name: 'heightCm', label: 'Hauteur (cm)', required: true, inputMode: 'decimal' },
                      ...(o.waitingFor ? [{ name: 'partial', label: 'Expédier sans attendre les autres boutiques', type: 'select' as const, required: true, options: [{ value: 'false', label: 'Non, attendre' }, { value: 'true', label: 'Oui, expédier maintenant' }] }] : []),
                    ]}
                    onSubmit={async (v) => {
                      await api(`/admin/logistics/orders/${o.orderId}/pack`, { method: 'POST', body: {
                        hubCode: v.hubCode, partial: v.partial === 'true',
                        packages: [{ weightKg: v.weightKg, lengthCm: v.lengthCm, widthCm: v.widthCm, heightCm: v.heightCm, items: items.map((i) => ({ orderItemId: i.id, quantity: i.quantity })) }],
                      } });
                      await res.reload();
                    }} />
                </div>
                {o.subOrders.map((s) => (
                  <p key={s.id}><strong>{s.number}</strong> · {s.store} — {s.items.map((i) => `${i.quantity} × ${i.title} (${i.weightKg} kg)`).join(', ')}</p>
                ))}
              </Card>
            );
          })}
        </div>
      )}
    </Loaded>
  );
}
