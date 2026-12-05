'use client';
import Link from 'next/link';
import { Alert, Card, Spinner } from '@yianen/ui';
import { dateShort, DISPUTE_STATUS, errorMessage, fcfa, StatusPill, useResource } from '@yianen/web';

interface Row { id: string; status: string; reason: string; amount: string; order: string; subOrder: string | null; store: string | null; createdAt: string }

export default function Page() {
  const res = useResource<Row[]>('/me/disputes');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-primary-900">Mes litiges</h1>
      {res.status === 'error' ? <Alert tone="danger">{errorMessage(res.error)}</Alert> : !res.data ? <Spinner label="Chargement…" /> : res.data.length === 0 ? (
        <p className="text-sm text-muted">Aucun litige. Un problème avec une commande livrée ? Ouvrez-la depuis « Mes commandes » puis « Signaler un problème ».</p>
      ) : res.data.map((d) => (
        <Card key={d.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <Link href={`/compte/litiges/${d.id}`} className="flex-1 font-semibold text-primary-700 hover:underline">{d.reason} — {d.subOrder ?? d.order}<span className="block text-xs font-normal text-muted">{d.store} · {fcfa(d.amount)} · ouvert le {dateShort(d.createdAt)}</span></Link>
          <StatusPill map={DISPUTE_STATUS} status={d.status} />
        </Card>
      ))}
    </div>
  );
}
