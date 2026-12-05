'use client';
import Link from 'next/link';
import { DataTable } from '@yianen/ui';
import { dateShort, DISPUTE_STATUS, fcfa, StatusPill, useResource } from '@yianen/web';
import type { DisputeRow } from '@/lib/types';

export default function Page() {
  const res = useResource<DisputeRow[]>('/seller/disputes');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">Un client peut ouvrir un litige après livraison. Les fonds de la commande sont bloqués jusqu’à la décision du support YIANEN : répondez avec les éléments utiles (photos au dépôt, échanges…).</p>
      <DataTable caption="Litiges" status={res.status === 'error' ? 'error' : res.data ? 'success' : 'loading'} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(d) => d.id} emptyTitle="Aucun litige"
        columns={[
          { key: 'order', header: 'Commande', cell: (d) => <Link className="font-semibold text-primary-700 hover:underline" href={`/litiges/${d.id}`}>{d.subOrder ?? d.order}</Link> },
          { key: 'reason', header: 'Motif', cell: (d) => d.reason },
          { key: 'amount', header: 'Montant', align: 'right', cell: (d) => fcfa(d.amount) },
          { key: 'status', header: 'Statut', cell: (d) => <StatusPill map={DISPUTE_STATUS} status={d.status} /> },
          { key: 'at', header: 'Ouvert le', cell: (d) => dateShort(d.createdAt) },
        ]} />
    </div>
  );
}
