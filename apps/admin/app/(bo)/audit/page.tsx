'use client';
import { useEffect, useState } from 'react';
import { Button, DataTable } from '@yianen/ui';
import { dateShort, qs, useAuth } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import type { AuditRow } from '@/lib/types';

/** Journal d'audit en lecture seule (append-only en base), du plus récent au plus ancien. */
function Audit() {
  const { api } = useAuth();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'error' | 'success'>('loading');
  const load = async (before?: string) => {
    try {
      const r = await api<{ data: AuditRow[]; nextCursor: string | null }>(`/admin/audit-logs${qs({ before, limit: 50 })}`);
      setRows((l) => (before ? [...l, ...r.data] : r.data));
      setCursor(r.nextCursor);
      setState('success');
    } catch {
      setState('error');
    }
  };
  useEffect(() => { void load(); }, []); // chargement initial uniquement
  return (
    <div className="flex flex-col gap-4">
      <DataTable caption="Journal d’audit" status={state} onRetry={() => void load()} rows={rows} rowKey={(r) => r.id} emptyTitle="Journal vide"
        columns={[
          { key: 'at', header: 'Date', cell: (r) => dateShort(r.createdAt) },
          { key: 'a', header: 'Action', cell: (r) => <code className="text-xs">{r.action}</code> },
          { key: 'r', header: 'Ressource', cell: (r) => <span className="text-xs">{r.resourceType}{r.resourceId ? ` · ${r.resourceId}` : ''}</span> },
          { key: 'u', header: 'Auteur', cell: (r) => r.actorId ?? 'système' },
          { key: 'ip', header: 'IP', cell: (r) => r.ip ?? '—' },
        ]} />
      {cursor ? <div><Button variant="secondary" onClick={() => void load(cursor)}>Charger plus</Button></div> : null}
    </div>
  );
}

export default function Page() {
  return <RequirePermission perm="audit_logs:read"><Audit /></RequirePermission>;
}
