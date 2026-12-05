'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button, DataTable } from '@yianen/ui';
import { dateShort, errorMessage, FilterChips, qs, SELLER_STATUS, StatusPill, useAuth } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import type { SellerRow } from '@/lib/types';

const FILTERS = [{ value: '', label: 'Tous' }, ...['PENDING', 'NEEDS_COMPLETION', 'APPROVED', 'SUSPENDED', 'REJECTED', 'DRAFT', 'CLOSED'].map((s) => ({ value: s, label: SELLER_STATUS[s]![0] }))];

function Sellers() {
  const { api } = useAuth();
  const sp = useSearchParams();
  const [status, setStatus] = useState(sp.get('statut') ?? 'PENDING');
  const [rows, setRows] = useState<SellerRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'error' | 'success'>('loading');
  const [error, setError] = useState<string | null>(null);
  const load = async (before?: string) => {
    if (!before) setState('loading');
    try {
      const r = await api<{ data: SellerRow[]; nextCursor: string | null }>(`/admin/sellers${qs({ status, before, limit: 50 })}`);
      setRows((l) => (before ? [...l, ...r.data] : r.data));
      setCursor(r.nextCursor);
      setState('success');
    } catch (e) {
      setError(errorMessage(e));
      setState('error');
    }
  };
  useEffect(() => { void load(); }, [status]);
  return (
    <div className="flex flex-col gap-4">
      <FilterChips label="Filtrer par statut" value={status} onChange={setStatus} options={FILTERS} />
      {error && state === 'error' ? <p className="sr-only">{error}</p> : null}
      <DataTable caption="Dossiers vendeurs" status={state} onRetry={() => void load()} rows={rows} rowKey={(s) => s.id} emptyTitle="Aucun dossier"
        columns={[
          { key: 'name', header: 'Vendeur', cell: (s) => <Link href={`/vendeurs/${s.id}`} className="font-semibold text-primary-700 hover:underline">{s.legalName}<span className="block text-xs font-normal text-muted">{s.storeName ?? '—'}</span></Link> },
          { key: 'type', header: 'Forme', cell: (s) => (s.type === 'COMPANY' ? 'Société' : 'Individuel') },
          { key: 'status', header: 'Statut', cell: (s) => <StatusPill map={SELLER_STATUS} status={s.status} /> },
          { key: 'docs', header: 'Pièces', align: 'right', cell: (s) => s.documents },
          { key: 'at', header: 'Soumis le', cell: (s) => dateShort(s.submittedAt) },
        ]} />
      {cursor ? <div><Button variant="secondary" onClick={() => void load(cursor)}>Charger plus</Button></div> : null}
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="sellers:read"><Suspense><Sellers /></Suspense></RequirePermission>;
}
