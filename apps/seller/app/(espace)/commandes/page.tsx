'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { DataTable } from '@yianen/ui';
import { dateShort, fcfa, FilterChips, PAYMENT_LABELS, qs, StatusPill, SUB_ORDER_STATUS, useResource } from '@yianen/web';
import { pages, type Paged, type SubOrder } from '@/lib/types';

const FILTERS = [{ value: '', label: 'Toutes' }, ...['PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'REJECTED_BY_SELLER', 'CANCELLED'].map((s) => ({ value: s, label: SUB_ORDER_STATUS[s]![0] }))];

function Orders() {
  const sp = useSearchParams();
  const [status, setStatus] = useState(sp.get('statut') ?? '');
  const [page, setPage] = useState(1);
  const res = useResource<Paged<SubOrder>>(`/seller/orders${qs({ status, page })}`);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer par statut" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={FILTERS} />
      <DataTable caption="Mes commandes" status={res.status === 'error' ? 'error' : res.data ? 'success' : 'loading'} onRetry={() => void res.reload()}
        rows={res.data?.data ?? []} rowKey={(o) => o.id} page={page} totalPages={res.data ? pages(res.data) : 1} onPageChange={setPage} emptyTitle="Aucune commande"
        columns={[
          { key: 'number', header: 'Commande', cell: (o) => <Link className="font-semibold text-primary-700 hover:underline" href={`/commandes/${o.id}`}>{o.number}</Link> },
          { key: 'date', header: 'Date', cell: (o) => dateShort(o.createdAt) },
          { key: 'status', header: 'Statut', cell: (o) => <StatusPill map={SUB_ORDER_STATUS} status={o.status} /> },
          { key: 'items', header: 'Articles', cell: (o) => o.items.reduce((a, i) => a + i.quantity, 0) },
          { key: 'dest', header: 'Destination', cell: (o) => o.destination.location },
          { key: 'pay', header: 'Paiement', cell: (o) => PAYMENT_LABELS[o.paymentMethod] ?? o.paymentMethod },
          { key: 'total', header: 'Montant', align: 'right', cell: (o) => fcfa(o.itemsSubtotal) },
        ]} />
    </div>
  );
}

export default function Page() {
  return <Suspense><Orders /></Suspense>;
}
