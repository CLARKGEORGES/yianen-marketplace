'use client';
import { useParams } from 'next/navigation';
import { DisputeThread, Loaded, useAuth, useResource, type DisputeData } from '@yianen/web';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { api } = useAuth();
  const res = useResource<DisputeData>(`/seller/disputes/${id}`);
  return (
    <div className="max-w-3xl">
      <Loaded resource={res}>
        {(d) => <DisputeThread dispute={d} me="SELLER" onSend={async (body) => { await api(`/seller/disputes/${id}/messages`, { method: 'POST', body: { body } }); await res.reload(); }} />}
      </Loaded>
    </div>
  );
}
