'use client';
import { formatXof } from '@yianen/utils';
import { Store, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { UiLink } from '../lib/link';
import { QuantityStepper } from './quantity-stepper';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
export const SUB_ORDER_STATUS: Record<string, { label: string; tone: Tone }> = {
  AWAITING_PAYMENT: { label: 'En attente de paiement', tone: 'warning' },
  PENDING_SELLER: { label: 'En attente du vendeur', tone: 'warning' },
  ACCEPTED: { label: 'Acceptée', tone: 'info' },
  REJECTED_BY_SELLER: { label: 'Refusée par le vendeur', tone: 'danger' },
  PREPARING: { label: 'En préparation', tone: 'info' },
  READY_FOR_PICKUP: { label: 'Prête pour collecte', tone: 'info' },
  PICKED_UP: { label: 'Collectée', tone: 'primary' },
  AT_HUB: { label: 'Au centre YIANEN', tone: 'primary' },
  QC_PASSED: { label: 'Contrôlée', tone: 'primary' },
  QC_FAILED: { label: 'Contrôle refusé', tone: 'danger' },
  OUT_FOR_DELIVERY: { label: 'En cours de livraison', tone: 'primary' },
  DELIVERED: { label: 'Livrée', tone: 'success' },
  DELIVERY_FAILED: { label: 'Échec de livraison', tone: 'danger' },
  RETURNED_TO_SELLER: { label: 'Retournée au vendeur', tone: 'neutral' },
  CANCELLED: { label: 'Annulée', tone: 'neutral' },
  CLOSED: { label: 'Clôturée', tone: 'neutral' },
};

export function OrderStatusBadge({ status }: { status: string }) {
  const s = SUB_ORDER_STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export interface CartLineData { id: string; title: string; href: string; imageUrl: string; options?: string; unitPrice: string; quantity: number; maxQuantity: number }

/** Ligne de panier : quantité bornée par le stock, suppression avec état de chargement. */
export function CartLine({ line, onQuantityChange, onRemove }: {
  line: CartLineData; onQuantityChange: (id: string, q: number) => Promise<void> | void; onRemove: (id: string) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void> | void) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const total = (BigInt(Math.round(Number(line.unitPrice))) * BigInt(line.quantity)).toString();
  return (
    <li className="flex gap-3 py-4" aria-busy={busy}>
      <img src={line.imageUrl} alt="" className="size-20 shrink-0 rounded-[var(--radius-md)] bg-subtle object-cover sm:size-24" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <UiLink href={line.href} className="line-clamp-2 text-sm font-semibold hover:text-primary-700">{line.title}</UiLink>
            {line.options ? <p className="text-xs text-muted">{line.options}</p> : null}
          </div>
          <p className="whitespace-nowrap text-sm font-extrabold">{formatXof(total)}</p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <QuantityStepper value={line.quantity} max={line.maxQuantity} disabled={busy} label={`Quantité pour ${line.title}`}
            onChange={(q) => run(() => onQuantityChange(line.id, q))} />
          <Button variant="ghost" size="sm" onClick={() => run(() => onRemove(line.id))} disabled={busy} aria-label={`Retirer « ${line.title} » du panier`}>
            <Trash2 aria-hidden /><span className="hidden sm:inline">Retirer</span>
          </Button>
        </div>
        {line.quantity >= line.maxQuantity ? <p className="text-xs text-accent-800">Stock maximum atteint</p> : null}
      </div>
    </li>
  );
}

/** Groupe de lignes par vendeur (une sous-commande par vendeur au paiement). */
export function CartSellerGroup({ storeName, children }: { storeName: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-line bg-surface px-4">
      <h3 className="flex items-center gap-2 border-b border-line py-3 text-sm font-bold"><Store className="size-4 text-primary-700" aria-hidden />Vendu par {storeName}</h3>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

export function CartSummary({ subtotal, discount, delivery, total, onCheckout, checkoutDisabled, note }: {
  subtotal: string; discount?: string; delivery: string | null; total: string; onCheckout: () => void; checkoutDisabled?: boolean; note?: string;
}) {
  const row = 'flex justify-between text-sm';
  return (
    <aside aria-label="Récapitulatif" className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
      <h2 className="text-base font-bold">Récapitulatif</h2>
      <p className={row}><span className="text-ink-soft">Sous-total</span><span>{formatXof(subtotal)}</span></p>
      {discount && discount !== '0' ? <p className={row}><span className="text-ink-soft">Réductions</span><span className="text-success">−{formatXof(discount)}</span></p> : null}
      <p className={row}><span className="text-ink-soft">Livraison</span><span>{delivery === null ? 'Calculée à l’étape suivante' : formatXof(delivery)}</span></p>
      <p className="flex justify-between border-t border-line pt-3 text-base font-extrabold"><span>Total</span><span>{formatXof(total)}</span></p>
      <Button size="lg" block onClick={onCheckout} disabled={checkoutDisabled}>Passer la commande</Button>
      {note ? <p className="text-center text-xs text-muted">{note}</p> : null}
    </aside>
  );
}
