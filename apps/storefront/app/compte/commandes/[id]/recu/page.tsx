'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Alert, Button, Logo, Spinner } from '@yianen/ui';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/client-api';
import { dateFr, fcfa, optionsLabel, ORDER_STATUS, PAYMENT_LABELS } from '@/lib/format';
import type { Order } from '@/lib/types';

/**
 * Récapitulatif imprimable (ou « Enregistrer en PDF » depuis le navigateur).
 * Ce n'est pas une facture : la facturation (mentions légales, TVA) attend la validation de l'expert-comptable.
 */
export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { api } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Order>(`/me/orders/${id}`).then(setOrder).catch((e) => setError(errorMessage(e))); }, [api, id]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!order) return <Spinner label="Chargement…" />;
  return (
    <article className="mx-auto max-w-2xl bg-white p-6 text-sm text-black print:p-0">
      <div className="mb-6 flex items-start justify-between">
        <Logo />
        <Button className="print:hidden" onClick={() => window.print()}>Imprimer</Button>
      </div>
      <h1 className="text-xl font-bold">Récapitulatif de commande {order.number}</h1>
      <p className="mb-4 text-xs">Document d’information — ne vaut pas facture.</p>
      <p>Date : {dateFr(order.placedAt)} · Statut : {ORDER_STATUS[order.status] ?? order.status} · Paiement : {PAYMENT_LABELS[order.paymentMethod] ?? order.paymentMethod}</p>
      <p className="mb-4">Livraison : {order.shippingAddress.recipientName}, {order.shippingAddress.street}, {order.shippingAddress.location} — {order.shippingAddress.phone}</p>
      <table className="w-full border-collapse">
        <thead><tr className="border-b text-left"><th className="py-1">Article</th><th>Boutique</th><th className="text-right">Qté</th><th className="text-right">Prix unitaire</th><th className="text-right">Total</th></tr></thead>
        <tbody>
          {order.subOrders.flatMap((s) => s.items.map((i) => (
            <tr key={i.id} className="border-b"><td className="py-1">{i.title}{i.options ? ` (${optionsLabel(i.options)})` : ''}<br /><span className="text-xs">Réf. {i.sku}</span></td><td>{s.store.name}</td><td className="text-right">{i.quantity}</td><td className="text-right">{fcfa(i.unitPrice)}</td><td className="text-right">{fcfa(i.lineTotal)}</td></tr>
          )))}
        </tbody>
      </table>
      <dl className="ml-auto mt-4 grid w-64 grid-cols-2 gap-1">
        <dt>Articles</dt><dd className="text-right">{fcfa(order.itemsSubtotal)}</dd>
        {order.deliveryLines.map((l) => <div key={l.code} className="contents"><dt>{l.label}</dt><dd className="text-right">{fcfa(l.amount)}</dd></div>)}
        {order.discount !== '0' ? <><dt>Remise</dt><dd className="text-right">−{fcfa(order.discount)}</dd></> : null}
        <dt className="font-bold">Total</dt><dd className="text-right font-bold">{fcfa(order.total)}</dd>
      </dl>
    </article>
  );
}
