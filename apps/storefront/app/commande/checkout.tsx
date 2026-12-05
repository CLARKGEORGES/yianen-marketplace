'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Input, Label, Spinner, toast } from '@yianen/ui';
import { AddressForm } from '@/components/address-form';
import { useAuth } from '@/lib/auth';
import { useCart } from '@/lib/cart';
import { ApiError, errorMessage, idempotencyKey } from '@/lib/client-api';
import { fcfa } from '@/lib/format';
import type { Address, CheckoutPreview } from '@/lib/types';

/**
 * Validation de commande : adresse → récapitulatif recalculé par le serveur → confirmation.
 * Le total affiché est envoyé avec la commande : s'il a changé entre-temps, le serveur refuse et le récapitulatif est mis à jour.
 */
export function Checkout() {
  const router = useRouter();
  const { api } = useAuth();
  const { refresh: refreshCart } = useCart();
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | undefined>();
  const [preview, setPreview] = useState<CheckoutPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const attempt = useRef<{ key: string; total: string } | null>(null);

  useEffect(() => {
    api<Address[]>('/me/addresses').then((list) => {
      setAddresses(list);
      setAddressId(list.find((a) => a.isDefault)?.id ?? list[0]?.id ?? null);
      if (!list.length) setAdding(true);
    }).catch((e) => setPreviewError(errorMessage(e)));
  }, [api]);

  const loadPreview = useCallback(async (couponCode?: string) => {
    if (!addressId) return;
    setPreviewError(null);
    try {
      const p = await api<CheckoutPreview>('/me/checkout/preview', { method: 'POST', body: { addressId, ...(couponCode ? { couponCode } : {}) } });
      setPreview(p);
      setAppliedCoupon(couponCode);
    } catch (e) {
      setPreview(null);
      if (e instanceof ApiError && e.code === 'CART_HAS_ISSUES') { router.replace('/panier'); return; }
      if (e instanceof ApiError && e.code === 'CART_EMPTY') { router.replace('/panier'); return; }
      if (couponCode && e instanceof ApiError && e.code.startsWith('COUPON')) { toast.error(e.message); return loadPreview(undefined); }
      setPreviewError(errorMessage(e));
    }
  }, [addressId, api, router]);

  useEffect(() => { void loadPreview(appliedCoupon); }, [addressId]);

  const place = async () => {
    if (!preview || !addressId) return;
    // Même clé pour les nouvelles tentatives d'un même total (double clic, réseau coupé) : une seule commande
    if (!attempt.current || attempt.current.total !== preview.total) attempt.current = { key: idempotencyKey(), total: preview.total };
    setPlacing(true);
    try {
      const r = await api<{ orderId: string; orderNumber: string }>('/me/checkout', {
        method: 'POST', headers: { 'idempotency-key': attempt.current.key },
        body: { addressId, paymentMethod: 'CASH_ON_DELIVERY', expectedTotal: preview.total, ...(appliedCoupon ? { couponCode: appliedCoupon } : {}) },
      });
      await refreshCart();
      router.push(`/compte/commandes/${r.orderId}?confirmation=1`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PRICE_CHANGED') {
        toast.warning('Le montant a changé : vérifiez le nouveau total avant de confirmer.');
        await loadPreview(appliedCoupon);
      } else if (e instanceof ApiError && (e.code === 'CART_HAS_ISSUES' || e.code === 'OUT_OF_STOCK')) {
        toast.error(e.message);
        router.push('/panier');
      } else {
        toast.error(errorMessage(e));
      }
    } finally {
      setPlacing(false);
    }
  };

  if (!addresses) return previewError ? <Alert tone="danger">{previewError}</Alert> : <div className="flex justify-center py-16"><Spinner label="Chargement…" /></div>;
  const cod = preview?.paymentMethods.cashOnDelivery;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary-900">Finaliser ma commande</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="flex flex-col gap-6">
          <Card className="p-5">
            <h2 className="mb-3 text-lg font-semibold">1. Adresse de livraison</h2>
            {addresses.length ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">Choisissez une adresse</legend>
                {addresses.map((a) => (
                  <label key={a.id} className="flex cursor-pointer gap-3 rounded-xl border border-line p-3 has-[:checked]:border-primary-700 has-[:checked]:bg-primary-50">
                    <input type="radio" name="address" value={a.id} checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="mt-1 size-4 accent-primary-700" />
                    <span className="text-sm">
                      <span className="font-semibold">{a.recipientName}</span>{a.label ? ` · ${a.label}` : ''}<br />
                      {a.street}, {a.location.name}{a.landmark ? ` (${a.landmark})` : ''}<br />{a.phone}
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            {adding ? (
              <div className="mt-4"><AddressForm onSaved={(a) => { setAddresses([...addresses.map((x) => (a.isDefault ? { ...x, isDefault: false } : x)), a]); setAddressId(a.id); setAdding(false); }} onCancel={addresses.length ? () => setAdding(false) : undefined} /></div>
            ) : <Button variant="secondary" className="mt-3" onClick={() => setAdding(true)}>Ajouter une adresse</Button>}
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-lg font-semibold">2. Paiement</h2>
            {!preview ? (addressId ? <Spinner label="Calcul en cours…" /> : <p className="text-sm text-muted">Choisissez d’abord une adresse.</p>) : cod?.available ? (
              <label className="flex gap-3 rounded-xl border border-primary-700 bg-primary-50 p-3">
                <input type="radio" name="payment" checked readOnly className="mt-1 size-4 accent-primary-700" />
                <span className="text-sm"><span className="font-semibold">Paiement à la livraison</span><br />Vous réglez {fcfa(preview.total)} en espèces au livreur, à la réception. Prévoyez l’appoint.</span>
              </label>
            ) : (
              <Alert tone="warning" title="Paiement à la livraison indisponible pour cette commande">{cod?.reason}</Alert>
            )}
            <p className="mt-3 text-sm text-muted">Le paiement en ligne (Orange Money, MTN MoMo, Wave, carte) n’est pas encore ouvert.</p>
          </Card>
        </div>

        <Card className="flex h-fit flex-col gap-4 p-5 lg:sticky lg:top-24">
          <h2 className="text-lg font-semibold">Récapitulatif</h2>
          {previewError ? <Alert tone="danger">{previewError}</Alert> : null}
          {preview ? (
            <>
              {preview.groups.map((g) => (
                <div key={g.store} className="text-sm">
                  <p className="font-semibold">{g.store}</p>
                  <ul>{g.lines.map((l) => <li key={l.variantId} className="flex justify-between gap-3"><span>{l.quantity} × {l.title}</span><span className="whitespace-nowrap">{fcfa(l.lineTotal)}</span></li>)}</ul>
                </div>
              ))}
              <dl className="flex flex-col gap-1 border-t border-line pt-3 text-sm">
                <div className="flex justify-between"><dt>Articles</dt><dd>{fcfa(preview.itemsSubtotal)}</dd></div>
                {preview.delivery.lines.map((l) => <div key={l.code} className="flex justify-between text-ink-soft"><dt>{l.label}</dt><dd>{fcfa(l.amount)}</dd></div>)}
                {preview.discount !== '0' ? <div className="flex justify-between text-success"><dt>Code {preview.coupon}</dt><dd>−{fcfa(preview.discount)}</dd></div> : null}
                <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>Total</dt><dd data-testid="checkout-total">{fcfa(preview.total)}</dd></div>
              </dl>
              <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void loadPreview(coupon.trim().toUpperCase() || undefined); }}>
                <div className="flex flex-1 flex-col gap-1.5"><Label htmlFor="coupon">Code promo</Label><Input id="coupon" value={coupon} onChange={(e) => setCoupon(e.target.value)} autoCapitalize="characters" /></div>
                <Button type="submit" variant="secondary" disabled={!coupon.trim()}>Appliquer</Button>
              </form>
              {cod?.available ? (
                <Button size="lg" onClick={place} loading={placing}>Confirmer la commande · {fcfa(preview.total)}</Button>
              ) : null}
              <p className="text-xs text-muted">En confirmant, vous acceptez que la commande soit préparée par chaque vendeur, contrôlée par YIANEN puis livrée à l’adresse choisie.</p>
            </>
          ) : addressId && !previewError ? <Spinner label="Calcul en cours…" /> : null}
        </Card>
      </div>
    </div>
  );
}
