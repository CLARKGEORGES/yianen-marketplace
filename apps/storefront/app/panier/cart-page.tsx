'use client';
import { useRouter } from 'next/navigation';
import { Alert, Button, CartLine, CartSellerGroup, CartSummary, EmptyState, Spinner, toast } from '@yianen/ui';
import { ShoppingCart } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useCart } from '@/lib/cart';
import { errorMessage } from '@/lib/client-api';
import { fcfa, optionsLabel } from '@/lib/format';
import type { CartLine as Line } from '@/lib/types';

const ISSUE: Record<string, string> = {
  UNAVAILABLE: 'Ce produit n’est plus vendu : retirez-le pour continuer.',
  OUT_OF_STOCK: 'Épuisé : retirez-le pour continuer.',
  QUANTITY_REDUCED: 'Stock insuffisant : ajustez la quantité.',
  PRICE_CHANGED: 'Le prix a changé depuis votre ajout.',
};

export function CartPage() {
  const router = useRouter();
  const { status } = useAuth();
  const { cart, ready, setQuantity, remove } = useCart();
  const act = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { toast.error(errorMessage(e)); } };

  if (!ready) return <div className="flex justify-center py-16"><Spinner label="Chargement du panier…" /></div>;
  if (!cart.lines.length) {
    return <EmptyState icon={ShoppingCart} title="Votre panier est vide" description="Parcourez le catalogue pour trouver votre bonheur." action={<Button onClick={() => router.push('/recherche')}>Découvrir les produits</Button>} />;
  }
  const toCheckout = () => router.push(status === 'authenticated' ? '/commande' : `/connexion?retour=${encodeURIComponent('/commande')}`);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary-900">Mon panier</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-4">
          {cart.hasIssues ? <Alert tone="warning" title="Certains articles ont changé">Corrigez les articles signalés pour pouvoir commander.</Alert> : null}
          {cart.groups.map((g) => (
            <CartSellerGroup key={g.store.sellerId} storeName={g.store.name}>
              {g.lines.map((l: Line) => (
                <div key={l.variantId} className="flex flex-col gap-1">
                  <CartLine
                    line={{ id: l.variantId, title: l.title, href: `/p/${l.slug}-${l.productId}`, imageUrl: l.imageUrl ?? '', options: optionsLabel(l.options), unitPrice: l.unitPrice, quantity: l.quantity, maxQuantity: Math.max(l.maxQuantity, 1) }}
                    onQuantityChange={(id, q) => act(() => setQuantity(id, q))}
                    onRemove={(id) => act(() => remove(id))}
                  />
                  {l.issues.map((i) => (
                    <p key={i} className="text-sm text-warning" role="status">
                      {ISSUE[i]}{i === 'PRICE_CHANGED' && l.previousPrice ? ` (avant : ${fcfa(l.previousPrice)})` : ''}
                      {i === 'QUANTITY_REDUCED' && l.purchasableQuantity > 0 ? (
                        <Button variant="link" className="ml-2" onClick={() => act(() => setQuantity(l.variantId, l.purchasableQuantity))}>Passer à {l.purchasableQuantity}</Button>
                      ) : null}
                    </p>
                  ))}
                </div>
              ))}
            </CartSellerGroup>
          ))}
        </div>
        <CartSummary subtotal={cart.subtotal} delivery={null} total={cart.subtotal} onCheckout={toCheckout} checkoutDisabled={cart.hasIssues}
          note="Les frais de livraison sont calculés à l’étape suivante selon votre commune." />
      </div>
    </div>
  );
}
