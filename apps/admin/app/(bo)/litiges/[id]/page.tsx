'use client';
import { useParams } from 'next/navigation';
import { Alert } from '@yianen/ui';
import { ActionDialog, DisputeThread, Loaded, useAuth, useResource, type DisputeData } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';

const OPEN = ['OPEN', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'UNDER_REVIEW'];

function Dispute() {
  const { id } = useParams<{ id: string }>();
  const { api, can } = useAuth();
  const res = useResource<DisputeData>(`/admin/disputes/${id}`);
  const decide = (outcome: 'CUSTOMER' | 'SELLER') => async (v: Record<string, string>) => {
    await api(`/admin/disputes/${id}/decide`, { method: 'POST', body: { outcome, resolution: v.resolution } });
    await res.reload();
  };
  const field = [{ name: 'resolution', label: 'Décision motivée (visible du client et du vendeur)', type: 'textarea' as const, required: true, minLength: 10 }];
  return (
    <Loaded resource={res}>
      {(d) => (
        <div className="flex max-w-3xl flex-col gap-6">
          {OPEN.includes(d.status) && can('disputes:decide') ? (
            <div className="flex flex-wrap gap-2">
              <ActionDialog label="Trancher pour le client" variant="primary" title="Donner raison au client" confirmLabel="Valider la décision" success="Litige tranché en faveur du client"
                description="Les fonds du vendeur restent bloqués jusqu’au remboursement du client." fields={field} onSubmit={decide('CUSTOMER')} />
              <ActionDialog label="Trancher pour le vendeur" title="Donner raison au vendeur" confirmLabel="Valider la décision" success="Litige tranché : fonds du vendeur libérés"
                description="Les retenues liées au litige sont levées." fields={field} onSubmit={decide('SELLER')} />
            </div>
          ) : null}
          {d.status === 'RESOLVED_CUSTOMER' ? <Alert tone="info">Remboursement du client à exécuter (module de paiement, Phase 9) : les fonds du vendeur restent bloqués d’ici là.</Alert> : null}
          <DisputeThread dispute={d} me="AGENT" onSend={async (body) => { await api(`/admin/disputes/${id}/messages`, { method: 'POST', body: { body } }); await res.reload(); }} />
        </div>
      )}
    </Loaded>
  );
}

export default function Page() {
  return <RequirePermission perm="tickets:handle"><Dispute /></RequirePermission>;
}
