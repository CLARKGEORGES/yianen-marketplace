'use client';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable } from '@yianen/ui';
import { dateShort, DISPUTE_STATUS, fcfa, FilterChips, qs, StatusPill, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { tableStatus, type DisputeRow } from '@/lib/types';

const FILTERS = [{ value: '', label: 'Tous' }, ...['UNDER_REVIEW', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'RESOLVED_CUSTOMER', 'RESOLVED_SELLER'].map((s) => ({ value: s, label: DISPUTE_STATUS[s]![0] }))];

function Disputes() {
  const [status, setStatus] = useState('');
  const res = useResource<DisputeRow[]>(`/admin/disputes${qs({ status })}`);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer par statut" value={status} onChange={setStatus} options={FILTERS} />
      <DataTable caption="Litiges" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(d) => d.id} emptyTitle="Aucun litige"
        columns={[
          { key: 'o', header: 'Commande', cell: (d) => <Link className="font-semibold text-primary-700 hover:underline" href={`/litiges/${d.id}`}>{d.subOrder ?? d.order}</Link> },
          { key: 'store', header: 'Boutique', cell: (d) => d.store ?? '—' },
          { key: 'reason', header: 'Motif', cell: (d) => d.reason },
          { key: 'amount', header: 'Montant', align: 'right', cell: (d) => fcfa(d.amount) },
          { key: 'status', header: 'Statut', cell: (d) => <StatusPill map={DISPUTE_STATUS} status={d.status} /> },
          { key: 'at', header: 'Ouvert le', cell: (d) => dateShort(d.createdAt) },
        ]} />
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="tickets:handle"><Disputes /></RequirePermission>;
}
