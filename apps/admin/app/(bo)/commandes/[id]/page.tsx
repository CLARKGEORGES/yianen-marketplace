'use client';
import { useParams } from 'next/navigation';
import { Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@yianen/ui';
import { ActionDialog, dateFr, dateShort, Details, fcfa, Loaded, optionsLabel, ORDER_STATUS, PAYMENT_LABELS, Section, StatusPill, SUB_ORDER_STATUS, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import type { AdminOrder } from '@/lib/types';

const CANCELLABLE = ['AWAITING_PAYMENT', 'PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'];

function Order() {
  const { id } = useParams<{ id: string }>();
  const { api, can } = useAuth();
  const res = useResource<AdminOrder>(`/admin/orders/${id}`);
  return (
    <Loaded resource={res}>
      {(o) => (
        <div className="flex max-w-6xl flex-col gap-6">
          <Card className="flex flex-wrap items-center gap-3 p-5">
            <h2 className="flex-1 text-lg font-bold">Commande {o.number}</h2>
            <StatusPill map={ORDER_STATUS} status={o.status} />
            {can('orders:cancel') && o.subOrders.some((s) => CANCELLABLE.includes(s.status)) ? (
              <ActionDialog label="Annuler la commande" variant="ghost" destructive title="Annuler la commande" confirmLabel="Annuler la commande" success="Commande annulée"
                description="Seules les sous-commandes non encore collectées sont annulées ; le stock est remis en vente."
                fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
                onSubmit={async (v) => { await api(`/admin/orders/${id}/cancel`, { method: 'POST', body: { reason: v.reason } }); await res.reload(); }} />
            ) : null}
          </Card>
          <Details items={[
            ['Passée le', dateFr(o.placedAt)], ['Paiement', PAYMENT_LABELS[o.paymentMethod] ?? o.paymentMethod],
            ['Destinataire', `${o.shippingAddress.recipientName} · ${o.shippingAddress.phone}`], ['Adresse', `${o.shippingAddress.street}${o.shippingAddress.landmark ? ` (${o.shippingAddress.landmark})` : ''}, ${o.shippingAddress.location} — zone ${o.shippingAddress.zone}`],
            ['Articles', fcfa(o.itemsSubtotal)], ['Remise', fcfa(o.discount)], ['Livraison facturée', `${fcfa(o.deliveryFee)} (${o.deliveryLines.map((l) => `${l.label} ${fcfa(l.amount)}`).join(', ')})`],
            ['Coût logistique estimé', fcfa(o.estimatedDeliveryCost ?? null)], ['Total', fcfa(o.total)],
          ]} />
          {o.subOrders.map((s) => (
            <Section key={s.id} title={`${s.number} — ${s.store}`} actions={<>
              <StatusPill map={SUB_ORDER_STATUS} status={s.status} />
              {can('orders:cancel') && CANCELLABLE.includes(s.status) ? (
                <ActionDialog label="Annuler cette boutique" variant="ghost" destructive title={`Annuler ${s.number}`} confirmLabel="Annuler la sous-commande" success="Sous-commande annulée"
                  fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
                  onSubmit={async (v) => { await api(`/admin/orders/sub-orders/${s.id}/cancel`, { method: 'POST', body: { reason: v.reason } }); await res.reload(); }} />
              ) : null}
            </>}>
              <Card className="overflow-x-auto">
                <Table>
                  <caption className="sr-only">Articles de {s.number}</caption>
                  <TableHeader><tr><TableHead>Article</TableHead><TableHead className="text-right">Qté</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Commission</TableHead><TableHead className="text-right">Net vendeur</TableHead><TableHead>Règle</TableHead></tr></TableHeader>
                  <TableBody>
                    {s.items.map((i) => {
                      const c = i.commissions?.find((x) => x.type === 'INITIAL');
                      return (
                        <TableRow key={i.id} className={i.status !== 'ACTIVE' ? 'opacity-50' : ''}>
                          <TableCell>{i.title}<span className="block text-xs text-muted">{i.sku}{i.options ? ` · ${optionsLabel(i.options)}` : ''}{i.status !== 'ACTIVE' ? ' · annulé' : ''}</span></TableCell>
                          <TableCell className="text-right">{i.quantity}</TableCell>
                          <TableCell className="text-right">{fcfa(i.lineTotal)}</TableCell>
                          <TableCell className="text-right">{c ? `${fcfa(c.amount)} (${c.ratePercent} %)` : '—'}</TableCell>
                          <TableCell className="text-right">{c ? fcfa(c.sellerNet) : '—'}</TableCell>
                          <TableCell className="text-xs">{c ? `${c.ruleType} v${c.ruleVersion}` : '—'}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </Card>
            </Section>
          ))}
          {o.history?.length ? (
            <Section title="Historique">
              <Card className="p-5">
                <ol className="flex flex-col gap-2 text-sm">
                  {o.history.map((h, i) => <li key={i}><span className="text-muted">{dateShort(h.at)}</span> — {h.from ?? '∅'} → <strong>{h.to}</strong> ({h.actor}){h.reason ? ` : ${h.reason}` : ''}</li>)}
                </ol>
              </Card>
            </Section>
          ) : null}
        </div>
      )}
    </Loaded>
  );
}

export default function Page() {
  return <RequirePermission perm="orders:read"><Order /></RequirePermission>;
}
