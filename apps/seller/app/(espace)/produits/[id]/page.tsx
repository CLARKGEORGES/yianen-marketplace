'use client';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Card } from '@yianen/ui';
import { ActionDialog, AsyncButton, dateFr, Loaded, optionsLabel, PRODUCT_STATUS, Section, StatusPill, useAuth, useResource } from '@yianen/web';
import { ProductForm } from '@/components/product-form';
import type { Product } from '@/lib/types';

const EDITABLE = ['DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'REJECTED'];

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { api } = useAuth();
  const router = useRouter();
  const res = useResource<Product>(`/seller/products/${id}`);
  const act = (action: 'submit' | 'unpublish' | 'republish') => async () => { await api(`/seller/products/${id}/${action}`, { method: 'POST' }); await res.reload(); };
  return (
    <Loaded resource={res}>
      {(p) => (
        <div className="flex max-w-5xl flex-col gap-8">
          <Card className="flex flex-wrap items-center gap-3 p-5">
            <h2 className="flex-1 text-lg font-bold">{p.title}</h2>
            <StatusPill map={PRODUCT_STATUS} status={p.status} />
            {['DRAFT', 'REJECTED'].includes(p.status) ? <AsyncButton size="sm" success="Produit soumis à la modération" onAction={act('submit')}>Soumettre à la modération</AsyncButton> : null}
            {p.status === 'PUBLISHED' ? <AsyncButton size="sm" variant="secondary" success="Produit retiré de la vente" onAction={act('unpublish')}>Mettre hors ligne</AsyncButton> : null}
            {p.status === 'UNPUBLISHED' ? <AsyncButton size="sm" success="Produit remis en ligne" onAction={act('republish')}>Remettre en ligne</AsyncButton> : null}
            {p.status !== 'ARCHIVED' ? (
              <ActionDialog label="Supprimer" variant="ghost" destructive title="Supprimer ce produit ?" confirmLabel="Supprimer"
                description="Le produit est archivé : il disparaît du catalogue. Les commandes passées conservent leurs informations."
                onSubmit={async () => { await api(`/seller/products/${id}`, { method: 'DELETE' }); router.push('/produits'); }} />
            ) : null}
            {p.moderationReason ? <p className="w-full text-sm text-danger"><strong>Motif du refus :</strong> {p.moderationReason}</p> : null}
            {p.publishedAt ? <p className="w-full text-xs text-muted">En ligne depuis le {dateFr(p.publishedAt)} · version {p.version}</p> : null}
          </Card>

          <Section title="Stock" description="Le stock réservé correspond aux commandes en cours. Chaque modification est historisée avec son motif.">
            <Card className="divide-y divide-line">
              {p.variants.map((v) => (
                <div key={v.id} className="flex flex-wrap items-center gap-4 p-4 text-sm">
                  <span className="min-w-40 flex-1 font-medium">{v.sku}{v.optionValues ? <span className="block text-xs text-muted">{optionsLabel(v.optionValues)}</span> : null}</span>
                  <span>Physique : <strong>{v.stock.onHand}</strong></span>
                  <span>Réservé : <strong>{v.stock.reserved}</strong></span>
                  <span>Disponible : <strong className={v.stock.available === 0 ? 'text-danger' : ''}>{v.stock.available}</strong></span>
                  <ActionDialog label="Ajuster le stock" title={`Stock — ${v.sku}`} confirmLabel="Enregistrer" success="Stock mis à jour"
                    fields={[
                      { name: 'onHand', label: 'Quantité physique en stock', type: 'number', required: true, defaultValue: String(v.stock.onHand), inputMode: 'numeric' },
                      { name: 'reason', label: 'Motif', required: true, minLength: 3, placeholder: 'Réception fournisseur, inventaire…' },
                    ]}
                    onSubmit={async (vals) => { await api(`/seller/inventory/${v.id}`, { method: 'PUT', body: { onHand: Number(vals.onHand), reason: vals.reason } }); await res.reload(); }} />
                </div>
              ))}
            </Card>
          </Section>

          <Section title="Fiche produit">
            {EDITABLE.includes(p.status) ? (
              <>
                {p.status === 'PUBLISHED' || p.status === 'UNPUBLISHED' ? <Alert tone="warning">Modifier le titre, la description, la catégorie, la marque ou les photos renvoie le produit en modération. Les prix et dimensions s’appliquent immédiatement.</Alert> : null}
                <ProductForm key={p.version} product={p} onSaved={() => res.reload()} />
              </>
            ) : <Alert tone="info">{p.status === 'PENDING_REVIEW' ? 'Produit en cours de modération : modification impossible jusqu’à la décision.' : 'Produit archivé.'}</Alert>}
          </Section>
        </div>
      )}
    </Loaded>
  );
}
