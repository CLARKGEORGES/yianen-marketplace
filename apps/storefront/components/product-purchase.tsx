'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Price, QuantityStepper, toast } from '@yianen/ui';
import { useCart } from '@/lib/cart';
import { errorMessage } from '@/lib/client-api';
import { optionsLabel } from '@/lib/format';
import type { ProductVariant } from '@/lib/types';

/** Choix de la variante, quantité (bornée au stock affichable), ajout au panier ou achat immédiat. */
export function ProductPurchase({ title, variants }: { title: string; variants: ProductVariant[] }) {
  const router = useRouter();
  const { add } = useCart();
  const [selected, setSelected] = useState(variants.find((v) => v.inStock)?.id ?? variants[0]!.id);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState<'add' | 'buy' | null>(null);
  const v = variants.find((x) => x.id === selected)!;
  const max = Math.max(1, v.availableQuantity);

  const submit = async (mode: 'add' | 'buy') => {
    setBusy(mode);
    try {
      await add(v.id, Math.min(qty, max));
      if (mode === 'buy') router.push('/panier');
      else toast.success('Ajouté au panier', { description: title });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Price amount={v.price} compareAt={v.compareAtPrice} size="lg" />
      {variants.length > 1 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">Choisissez une option</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === selected} disabled={!x.inStock}
                onClick={() => { setSelected(x.id); setQty(1); }}
                className="min-h-11 rounded-lg border border-line-strong px-3 text-sm aria-pressed:border-primary-700 aria-pressed:bg-primary-50 aria-pressed:font-semibold disabled:cursor-not-allowed disabled:opacity-50 disabled:line-through">
                {optionsLabel(x.options) || x.sku}{x.inStock ? '' : ' (épuisé)'}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {v.inStock ? (
        <>
          <p className="text-sm font-medium text-success" role="status">{v.lowStock ? `Plus que ${v.availableQuantity} en stock` : 'En stock'}</p>
          <QuantityStepper value={qty} onChange={setQty} max={max} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button size="lg" onClick={() => submit('add')} loading={busy === 'add'} disabled={busy !== null}>Ajouter au panier</Button>
            <Button size="lg" variant="accent" onClick={() => submit('buy')} loading={busy === 'buy'} disabled={busy !== null}>Acheter maintenant</Button>
          </div>
        </>
      ) : (
        <Alert tone="warning" title="Épuisé">Ce produit n’est plus disponible pour le moment.</Alert>
      )}
    </div>
  );
}
