'use client';
import { DataTable } from '@yianen/ui';
import { dateShort, PICKUP_STATUS, StatusPill, useResource } from '@yianen/web';
import type { Pickup } from '@/lib/types';

export default function Page() {
  const res = useResource<Pickup[]>('/seller/pickups');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">Une collecte est demandée dès qu’une commande est prête. YIANEN fixe le créneau ; préparez le colis avec le numéro de commande.</p>
      <DataTable caption="Mes collectes" status={res.status === 'error' ? 'error' : res.data ? 'success' : 'loading'} onRetry={() => void res.reload()}
        rows={res.data ?? []} rowKey={(p) => p.id} emptyTitle="Aucune collecte"
        columns={[
          { key: 'order', header: 'Commande', cell: (p) => <span className="font-semibold">{p.subOrder}</span> },
          { key: 'status', header: 'Collecte', cell: (p) => <StatusPill map={PICKUP_STATUS} status={p.status} /> },
          { key: 'window', header: 'Créneau', cell: (p) => (p.windowStart ? `${dateShort(p.windowStart)} → ${dateShort(p.windowEnd)}` : 'À planifier par YIANEN') },
          { key: 'items', header: 'Articles', cell: (p) => p.items.map((i) => `${i.quantity} × ${i.title}`).join(', ') },
          { key: 'qc', header: 'Contrôle hub', cell: (p) => p.items.some((i) => i.qcStatus === 'FAILED') ? <span className="text-danger">Refusé{p.items.find((i) => i.qcNote)?.qcNote ? ` : ${p.items.find((i) => i.qcNote)!.qcNote}` : ''}</span> : p.items.every((i) => i.qcStatus === 'PASSED') ? 'Conforme' : '—' },
        ]} />
    </div>
  );
}
