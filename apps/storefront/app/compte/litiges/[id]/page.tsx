'use client';
import { useParams } from 'next/navigation';
import { DisputeThread, Loaded, useAuth, useResource, type DisputeData } from '@yianen/web';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { api } = useAuth();
  const res = useResource<DisputeData>(`/me/disputes/${id}`);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-primary-900">Litige</h1>
      <Loaded resource={res}>
        {(d) => <DisputeThread dispute={d} me="CUSTOMER" onSend={async (body) => { await api(`/me/disputes/${id}/messages`, { method: 'POST', body: { body } }); await res.reload(); }} />}
      </Loaded>
    </div>
  );
}
