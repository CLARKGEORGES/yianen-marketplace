'use client';
import { useParams } from 'next/navigation';
import { Alert, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@yianen/ui';
import { ActionDialog, AsyncButton, dateFr, Details, fcfa, Loaded, optionsLabel, PAYMENT_LABELS, Section, StatusPill, SUB_ORDER_STATUS, useAuth, useResource } from '@yianen/web';
import type { SubOrder } from '@/lib/types';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { api } = useAuth();
  const res = useResource<SubOrder>(`/seller/orders/${id}`);
  const act = (action: string, reason?: string) => async () => { await api(`/seller/orders/${id}/actions`, { method: 'POST', body: { action, reason } }); await res.reload(); };
  return (
    <Loaded resource={res}>
      {(o) => {
        const net = o.items.filter((i) => i.status === 'ACTIVE').reduce((a, i) => a + Number(i.commission?.sellerNet ?? 0), 0);
        return (
          <div className="flex max-w-5xl flex-col gap-6">
            <Card className="flex flex-wrap items-center gap-3 p-5">
              <h2 className="flex-1 text-lg font-bold">Commande {o.number}</h2>
              <StatusPill map={SUB_ORDER_STATUS} status={o.status} />
              {o.status === 'PENDING_SELLER' ? (
                <>
                  <AsyncButton size="sm" success="Commande acceptée" onAction={act('accept')}>Accepter</AsyncButton>
                  <ActionDialog label="Refuser" variant="ghost" destructive title="Refuser la commande" confirmLabel="Refuser la commande" success="Commande refusée"
                    description="Le client est prévenu et le stock réservé est libéré. Des refus répétés dégradent la note de la boutique."
                    fields={[{ name: 'reason', label: 'Motif communiqué au client', type: 'textarea', required: true, minLength: 5 }]}
                    onSubmit={async (v) => act('reject', v.reason)()} />
                </>
              ) : null}
              {o.status === 'ACCEPTED' ? <AsyncButton size="sm" success="Préparation commencée" onAction={act('preparing')}>Commencer la préparation</AsyncButton> : null}
              {o.status === 'PREPARING' ? <AsyncButton size="sm" success="Commande prête : une collecte est demandée" onAction={act('ready')}>Prête pour la collecte</AsyncButton> : null}
            </Card>
            {o.status === 'PENDING_SELLER' && o.acceptDeadline ? <Alert tone="warning">À accepter avant le {dateFr(o.acceptDeadline)}, sinon la commande est annulée automatiquement.</Alert> : null}
            {o.status === 'READY_FOR_PICKUP' ? <Alert tone="info">Un livreur YIANEN viendra collecter le colis. Le créneau apparaît dans « Collectes ».</Alert> : null}
            <Details items={[
              ['Passée le', dateFr(o.createdAt)], ['Paiement', PAYMENT_LABELS[o.paymentMethod] ?? o.paymentMethod],
              ['Livraison', `${o.destination.location} (zone ${o.destination.zone})`], ['Montant articles', fcfa(o.itemsSubtotal)], ['Net vendeur estimé', fcfa(net)],
            ]} />
            <Section title="Articles" description="Commission YIANEN figée au moment de la commande.">
              <Card className="overflow-x-auto">
                <Table>
                  <caption className="sr-only">Articles de la commande</caption>
                  <TableHeader><tr><TableHead>Article</TableHead><TableHead className="text-right">Qté</TableHead><TableHead className="text-right">Prix</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Commission</TableHead><TableHead className="text-right">Net</TableHead></tr></TableHeader>
                  <TableBody>
                    {o.items.map((i) => (
                      <TableRow key={i.id} className={i.status !== 'ACTIVE' ? 'opacity-50' : ''}>
                        <TableCell><span className="font-medium">{i.title}</span><span className="block text-xs text-muted">{i.sku}{i.options ? ` · ${optionsLabel(i.options)}` : ''}{i.status !== 'ACTIVE' ? ' · annulé' : ''}</span></TableCell>
                        <TableCell className="text-right">{i.quantity}</TableCell>
                        <TableCell className="text-right">{fcfa(i.unitPrice)}</TableCell>
                        <TableCell className="text-right">{fcfa(i.lineTotal)}</TableCell>
                        <TableCell className="text-right">{i.commission ? `${fcfa(i.commission.amount)} (${i.commission.ratePercent} %)` : '—'}</TableCell>
                        <TableCell className="text-right font-semibold">{i.commission ? fcfa(i.commission.sellerNet) : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            </Section>
          </div>
        );
      }}
    </Loaded>
  );
}
