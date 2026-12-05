'use client';
import { useState } from 'react';
import { Card, EmptyState } from '@yianen/ui';
import { ActionDialog, dateShort, fcfa, FilterChips, Loaded, PRODUCT_STATUS, qs, StatusPill, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import type { ModerationRow } from '@/lib/types';

const FILTERS = ['PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'UNPUBLISHED'].map((s) => ({ value: s, label: PRODUCT_STATUS[s]![0] }));

function Moderation() {
  const { api, can } = useAuth();
  const [status, setStatus] = useState('PENDING_REVIEW');
  const res = useResource<ModerationRow[]>(`/admin/products${qs({ status, limit: 50 })}`);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer par statut" value={status} onChange={setStatus} options={FILTERS} />
      <Loaded resource={res}>
        {(rows) => rows.length === 0 ? <EmptyState title="Aucun produit" description={status === 'PENDING_REVIEW' ? 'La file de modération est vide.' : undefined} /> : (
          <div className="flex flex-col gap-4">
            {rows.map((p) => (
              <Card key={p.id} className="flex flex-col gap-3 p-5 md:flex-row">
                <div className="flex shrink-0 gap-2 overflow-x-auto md:w-64 md:flex-wrap">
                  {p.images.filter(Boolean).map((u, i) => <img key={u!} src={u!} alt={`${p.title} — photo ${i + 1}`} className="size-28 rounded object-cover" />)}
                </div>
                <div className="flex flex-1 flex-col gap-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="flex-1 text-base font-bold">{p.title}</h2>
                    <StatusPill map={PRODUCT_STATUS} status={p.status} />
                  </div>
                  <p className="text-muted">{p.storeName} · {p.category} · {p.prices.map((x) => fcfa(x)).join(' / ')} · soumis le {dateShort(p.submittedAt)}</p>
                  {p.description ? <div className="prose prose-sm max-w-none rounded bg-subtle p-3" dangerouslySetInnerHTML={{ __html: p.description }} /> : <p className="italic text-muted">Sans description</p>}
                  {p.status === 'PENDING_REVIEW' && can('products:moderate') ? (
                    <div className="flex flex-wrap gap-2">
                      <ActionDialog label="Publier" variant="primary" title={`Publier « ${p.title} »`} confirmLabel="Publier" success="Produit publié"
                        onSubmit={async () => { await api(`/admin/products/${p.id}/approve`, { method: 'POST' }); await res.reload(); }} />
                      <ActionDialog label="Refuser" variant="ghost" destructive title="Refuser le produit" confirmLabel="Refuser" success="Produit refusé : le vendeur est notifié"
                        fields={[{ name: 'reason', label: 'Motif (communiqué au vendeur)', type: 'textarea', required: true, minLength: 10 }]}
                        onSubmit={async (v) => { await api(`/admin/products/${p.id}/reject`, { method: 'POST', body: { reason: v.reason } }); await res.reload(); }} />
                    </div>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="products:read"><Moderation /></RequirePermission>;
}
