'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Badge, Card, EmptyState, Pagination, Spinner } from '@yianen/ui';
import { Package } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/client-api';
import { dateFr, fcfa, ORDER_STATUS } from '@/lib/format';
import type { Order, Paginated } from '@/lib/types';

export default function OrdersPage() {
  const { api } = useAuth();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paginated<Order> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Paginated<Order>>(`/me/orders?page=${page}&perPage=10`).then(setData).catch((e) => setError(errorMessage(e))); }, [api, page]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner label="Chargement des commandes…" />;
  if (!data.total) return <EmptyState icon={Package} title="Aucune commande pour le moment" description="Vos commandes apparaîtront ici." />;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-primary-900">Mes commandes</h1>
      <ul className="flex flex-col gap-3">
        {data.data.map((o) => (
          <li key={o.id}>
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex flex-col gap-1">
                <Link href={`/compte/commandes/${o.id}`} className="font-semibold text-primary-700 hover:underline">Commande {o.number}</Link>
                <span className="text-sm text-muted">{dateFr(o.placedAt)} · {o.subOrders.reduce((n, s) => n + s.items.length, 0)} article(s) · {o.subOrders.length} boutique(s)</span>
              </div>
              <div className="flex items-center gap-3"><Badge>{ORDER_STATUS[o.status] ?? o.status}</Badge><span className="font-bold">{fcfa(o.total)}</span></div>
            </Card>
          </li>
        ))}
      </ul>
      {data.total > data.perPage ? <Pagination page={page} totalPages={Math.ceil(data.total / data.perPage)} onPageChange={setPage} /> : null}
    </div>
  );
}
