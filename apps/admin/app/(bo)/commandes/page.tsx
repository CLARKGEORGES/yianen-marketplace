'use client';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, Input } from '@yianen/ui';
import { dateShort, fcfa, FilterChips, ORDER_STATUS, PAYMENT_LABELS, qs, StatusPill, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { pages, tableStatus, type AdminOrder, type Paged } from '@/lib/types';

const FILTERS = [{ value: '', label: 'Toutes' }, ...['PROCESSING', 'PENDING_PAYMENT', 'PARTIALLY_DELIVERED', 'COMPLETED', 'CANCELLED', 'EXPIRED'].map((s) => ({ value: s, label: ORDER_STATUS[s]![0] }))];

function Orders() {
  const [status, setStatus] = useState('');
  const [number, setNumber] = useState('');
  const [page, setPage] = useState(1);
  const res = useResource<Paged<AdminOrder>>(`/admin/orders${qs({ status, number: number.trim(), page })}`);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer par statut" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={FILTERS} />
      <Input type="search" className="max-w-xs" placeholder="Numéro de commande (YN-…)" aria-label="Numéro de commande" value={number} onChange={(e) => { setNumber(e.target.value); setPage(1); }} />
      <DataTable caption="Commandes" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data?.data ?? []} rowKey={(o) => o.id}
        page={page} totalPages={res.data ? pages(res.data) : 1} onPageChange={setPage} emptyTitle="Aucune commande"
        columns={[
          { key: 'n', header: 'Commande', cell: (o) => <Link className="font-semibold text-primary-700 hover:underline" href={`/commandes/${o.id}`}>{o.number}</Link> },
          { key: 'at', header: 'Date', cell: (o) => dateShort(o.placedAt) },
          { key: 'status', header: 'Statut', cell: (o) => <StatusPill map={ORDER_STATUS} status={o.status} /> },
          { key: 'stores', header: 'Boutiques', cell: (o) => o.subOrders.map((s) => s.store).join(', ') },
          { key: 'dest', header: 'Livraison', cell: (o) => o.shippingAddress.location },
          { key: 'pay', header: 'Paiement', cell: (o) => PAYMENT_LABELS[o.paymentMethod] ?? o.paymentMethod },
          { key: 'total', header: 'Total', align: 'right', cell: (o) => fcfa(o.total) },
        ]} />
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="orders:read"><Orders /></RequirePermission>;
}
