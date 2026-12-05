'use client';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { buttonVariants, DataTable, Input } from '@yianen/ui';
import { fcfa, FilterChips, PRODUCT_STATUS, qs, StatusPill, useResource } from '@yianen/web';
import { pages, type Paged, type ProductRow } from '@/lib/types';

const FILTERS = [{ value: '', label: 'Tous' }, ...['PUBLISHED', 'PENDING_REVIEW', 'REJECTED', 'DRAFT', 'UNPUBLISHED'].map((s) => ({ value: s, label: PRODUCT_STATUS[s]![0] }))];

export default function Page() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const res = useResource<Paged<ProductRow>>(`/seller/products${qs({ status, q, page })}`);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips label="Filtrer par statut" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={FILTERS} />
        <Link href="/produits/nouveau" className={buttonVariants({})}><Plus aria-hidden />Nouveau produit</Link>
      </div>
      <Input type="search" placeholder="Rechercher un produit…" aria-label="Rechercher un produit" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-sm" />
      <DataTable caption="Mes produits" status={res.status === 'error' ? 'error' : res.data ? 'success' : 'loading'} onRetry={() => void res.reload()}
        rows={res.data?.data ?? []} rowKey={(p) => p.id} page={page} totalPages={res.data ? pages(res.data) : 1} onPageChange={setPage}
        emptyTitle="Aucun produit" emptyAction={<Link href="/produits/nouveau" className="text-sm font-semibold text-primary-700 underline">Créer mon premier produit</Link>}
        columns={[
          { key: 'title', header: 'Produit', cell: (p) => (
            <Link href={`/produits/${p.id}`} className="flex items-center gap-3 font-medium hover:underline">
              {p.imageUrl ? <img src={p.imageUrl} alt="" className="size-10 rounded object-cover" /> : <span className="size-10 rounded bg-subtle" aria-hidden />}
              {p.title}
            </Link>
          ) },
          { key: 'status', header: 'Statut', cell: (p) => <div className="flex flex-col gap-1"><StatusPill map={PRODUCT_STATUS} status={p.status} />{p.moderationReason ? <span className="max-w-60 text-xs text-danger">{p.moderationReason}</span> : null}</div> },
          { key: 'price', header: 'Prix', align: 'right', cell: (p) => (p.priceMin ? fcfa(p.priceMin) : '—') },
          { key: 'stock', header: 'Disponible', align: 'right', cell: (p) => <span className={p.available === 0 ? 'font-semibold text-danger' : ''}>{p.available}</span> },
        ]} />
    </div>
  );
}
