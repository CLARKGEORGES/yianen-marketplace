'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, ConfirmDialog, Input, Label, OrderStatusBadge, Spinner, toast } from '@yianen/ui';
import { ActionDialog, DISPUTE_REASON_LABELS } from '@yianen/web';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/client-api';
import { dateFr, fcfa, optionsLabel, ORDER_STATUS, PAYMENT_LABELS } from '@/lib/format';
import type { Order, OrderTracking } from '@/lib/types';

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const confirmation = useSearchParams().get('confirmation') === '1';
  const { api } = useAuth();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [tracking, setTracking] = useState<OrderTracking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      const [o, t] = await Promise.all([api<Order>(`/me/orders/${id}`), api<OrderTracking>(`/me/orders/${id}/tracking`)]);
      setOrder(o); setTracking(t);
    } catch (e) { setError(errorMessage(e)); }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!order) return <Spinner label="Chargement de la commande…" />;
  const cancellable = order.status === 'PENDING_PAYMENT' || order.subOrders.some((s) => s.status === 'PENDING_SELLER');

  const cancel = async () => {
    try {
      await api(`/me/orders/${order.id}/cancel`, { method: 'POST', body: { reason } });
      toast.success('Commande annulée');
      setCancelOpen(false);
      await load();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="flex flex-col gap-5">
      {confirmation ? (
        <Alert tone="success" title="Merci, votre commande est enregistrée">
          Chaque vendeur prépare ses articles, YIANEN les contrôle puis vous les livre.{order.paymentMethod === 'CASH_ON_DELIVERY' ? ` Vous réglerez ${fcfa(order.total)} à la livraison.` : ''}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-primary-900">Commande {order.number}</h1>
          <p className="text-sm text-muted">Passée le {dateFr(order.placedAt)} · {PAYMENT_LABELS[order.paymentMethod] ?? order.paymentMethod}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge>{ORDER_STATUS[order.status] ?? order.status}</Badge>
          <Link href={`/compte/commandes/${order.id}/recu`} className="inline-flex h-11 items-center rounded-[var(--radius-md)] border border-line-strong bg-surface px-4 text-sm font-semibold hover:bg-subtle">Récapitulatif imprimable</Link>
          {cancellable ? <Button variant="danger" onClick={() => setCancelOpen(true)}>Annuler</Button> : null}
        </div>
      </div>
      {order.cancelReason ? <Alert tone="info" title="Motif d’annulation">{order.cancelReason}</Alert> : null}

      {order.subOrders.map((s) => {
        const steps = tracking?.subOrders.find((t) => t.number === s.number)?.steps ?? [];
        return (
          <Card key={s.id} className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Boutique <Link href={`/boutique/${s.store.slug}`} className="text-primary-700 hover:underline">{s.store.name}</Link></h2>
              <span className="flex items-center gap-2">
                <OrderStatusBadge status={s.status} />
                {s.status === 'DELIVERED' ? (
                  <ActionDialog label="Signaler un problème" title={`Problème avec ${s.store.name}`} confirmLabel="Ouvrir le litige" success="Litige ouvert : le vendeur et le support YIANEN sont prévenus"
                    description="Décrivez précisément le problème. Le paiement du vendeur est bloqué pendant l’examen."
                    fields={[
                      { name: 'reason', label: 'Motif', type: 'select', required: true, options: Object.entries(DISPUTE_REASON_LABELS).map(([value, label]) => ({ value, label })) },
                      { name: 'description', label: 'Description (20 caractères minimum)', type: 'textarea', required: true, minLength: 20, maxLength: 2000 },
                    ]}
                    onSubmit={async (v) => { const r = await api<{ id: string }>(`/me/orders/${order.id}/disputes`, { method: 'POST', body: { subOrderId: s.id, ...v } }); router.push(`/compte/litiges/${r.id}`); }} />
                ) : null}
              </span>
            </div>
            <ul className="flex flex-col gap-1 text-sm">
              {s.items.map((i) => <li key={i.id} className="flex justify-between gap-3"><span>{i.quantity} × {i.title}{i.options ? ` (${optionsLabel(i.options)})` : ''}</span><span>{fcfa(i.lineTotal)}</span></li>)}
            </ul>
            {steps.length ? (
              <ol className="mt-3 flex flex-col gap-1 border-l-2 border-primary-200 pl-3 text-xs text-ink-soft" aria-label="Étapes">
                {steps.map((st, n) => <li key={n}><OrderStatusBadge status={st.status} /> <span className="ml-1">{dateFr(st.at)}</span></li>)}
              </ol>
            ) : null}
          </Card>
        );
      })}

      {tracking?.shipments.length ? (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Livraison</h2>
          {tracking.shipments.map((sh) => (
            <div key={sh.trackingNumber} className="mb-3 text-sm">
              <p>Colis <Link href={`/suivi/${sh.trackingNumber}`} className="font-mono font-semibold text-primary-700 hover:underline">{sh.trackingNumber}</Link>{sh.codAmount !== '0' ? ` · à régler à la livraison : ${fcfa(sh.codAmount)}` : ''}</p>
              <ol className="mt-1 flex flex-col gap-0.5 text-ink-soft">{sh.events.map((e, n) => <li key={n}>{dateFr(e.at)} — {e.label}</li>)}</ol>
            </div>
          ))}
        </Card>
      ) : null}

      <Card className="p-4">
        <dl className="grid gap-1 text-sm sm:max-w-sm">
          <div className="flex justify-between"><dt>Articles</dt><dd>{fcfa(order.itemsSubtotal)}</dd></div>
          {order.deliveryLines.map((l) => <div key={l.code} className="flex justify-between text-ink-soft"><dt>{l.label}</dt><dd>{fcfa(l.amount)}</dd></div>)}
          {order.discount !== '0' ? <div className="flex justify-between"><dt>Remise</dt><dd>−{fcfa(order.discount)}</dd></div> : null}
          <div className="flex justify-between font-bold"><dt>Total</dt><dd>{fcfa(order.total)}</dd></div>
        </dl>
        <p className="mt-3 text-sm text-ink-soft">Livraison à : {order.shippingAddress.recipientName}, {order.shippingAddress.street}, {order.shippingAddress.location}{order.shippingAddress.landmark ? ` (${order.shippingAddress.landmark})` : ''} — {order.shippingAddress.phone}</p>
      </Card>

      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} destructive title="Annuler la commande ?" confirmLabel="Annuler la commande" cancelLabel="Retour"
        description={(
          <div className="flex flex-col gap-1.5">
            <p>Les articles pas encore acceptés par leur vendeur seront annulés.</p>
            <Label htmlFor="reason">Motif (5 caractères minimum)</Label>
            <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        onConfirm={async () => { if (reason.trim().length < 5) { toast.error('Indiquez un motif (5 caractères minimum).'); return; } await cancel(); }} />
    </div>
  );
}
