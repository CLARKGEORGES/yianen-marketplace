'use client';
import { ExternalLink } from 'lucide-react';
import { useParams } from 'next/navigation';
import { Alert, Card } from '@yianen/ui';
import { ActionDialog, dateFr, Details, DOC_REVIEW_STATUS, DOCUMENT_LABELS, fcfa, Loaded, Section, SELLER_STATUS, StatusPill, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import type { SellerDetail, Wallet } from '@/lib/types';

function SellerWallet({ id }: { id: string }) {
  const w = useResource<Wallet>(`/admin/finance/sellers/${id}/wallet`);
  if (!w.data) return null;
  return <Details items={[['Disponible', fcfa(w.data.available)], ['En attente', fcfa(w.data.pending)], ['Bloqué', fcfa(w.data.blocked)], ['Reversé', fcfa(w.data.paidOutTotal)], ['Dette', fcfa(w.data.debt)]]} />;
}

function Seller() {
  const { id } = useParams<{ id: string }>();
  const { api, can } = useAuth();
  const res = useResource<SellerDetail>(`/admin/sellers/${id}`);
  const transition = (action: string) => async (v: Record<string, string>) => { await api(`/admin/sellers/${id}/transition`, { method: 'POST', body: { action, reason: v.reason } }); await res.reload(); };
  return (
    <Loaded resource={res}>
      {(s) => {
        const allAccepted = s.requiredDocuments.every((t) => s.documents.some((d) => d.documentType === t && d.reviewStatus === 'ACCEPTED'));
        return (
          <div className="flex max-w-5xl flex-col gap-6">
            <Card className="flex flex-wrap items-center gap-3 p-5">
              <h2 className="flex-1 text-lg font-bold">{s.legalName}{s.store ? <span className="block text-sm font-normal text-muted">{s.store.name}</span> : null}</h2>
              <StatusPill map={SELLER_STATUS} status={s.status} />
              {s.status === 'PENDING' && can('sellers:approve') ? (
                <>
                  <ActionDialog label="Approuver" variant="primary" title="Approuver le vendeur" confirmLabel="Approuver" success="Vendeur approuvé : boutique ouverte"
                    description={allAccepted ? 'La boutique est ouverte et le vendeur peut publier ses produits.' : 'Toutes les pièces obligatoires doivent être acceptées.'} onSubmit={transition('APPROVE')} />
                  <ActionDialog label="Demander un complément" title="Demander un complément" confirmLabel="Envoyer" success="Complément demandé"
                    fields={[{ name: 'reason', label: 'Ce qui manque (communiqué au vendeur)', type: 'textarea', required: true, minLength: 10 }]} onSubmit={transition('REQUEST_COMPLETION')} />
                  <ActionDialog label="Refuser" variant="ghost" destructive title="Refuser le dossier" confirmLabel="Refuser" success="Dossier refusé"
                    fields={[{ name: 'reason', label: 'Motif (communiqué au vendeur)', type: 'textarea', required: true, minLength: 10 }]} onSubmit={transition('REJECT')} />
                </>
              ) : null}
              {s.status === 'APPROVED' && can('sellers:suspend') ? (
                <ActionDialog label="Suspendre" variant="ghost" destructive title="Suspendre le vendeur" confirmLabel="Suspendre" success="Vendeur suspendu"
                  description="Ses produits sont retirés de la vente et ses reversements gelés selon le paramétrage."
                  fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 10 }]} onSubmit={transition('SUSPEND')} />
              ) : null}
              {s.status === 'SUSPENDED' && can('sellers:suspend') ? (
                <>
                  <ActionDialog label="Réactiver" variant="primary" title="Réactiver le vendeur" confirmLabel="Réactiver" success="Vendeur réactivé"
                    fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 10 }]} onSubmit={transition('REACTIVATE')} />
                  <ActionDialog label="Fermer définitivement" variant="ghost" destructive title="Fermer le compte vendeur" confirmLabel="Fermer" success="Compte vendeur fermé"
                    fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 10 }]} onSubmit={transition('CLOSE')} />
                </>
              ) : null}
              {s.statusReason ? <p className="w-full text-sm"><strong>Dernier motif :</strong> {s.statusReason}</p> : null}
            </Card>
            <Details items={[
              ['Forme', s.type === 'COMPANY' ? 'Société' : 'Individuel'], ['Nom commercial', s.tradeName], ['RCCM', s.rccm], ['Compte contribuable', s.taxId],
              ['Titulaire', s.owner.name], ['Contact', [s.owner.phone, s.owner.email].filter(Boolean).join(' · ') || '—'],
              ['Boutique', s.store ? `${s.store.name} (${s.store.status})` : '—'], ['Commune de collecte', s.store?.pickupCommune ?? '—'],
            ]} />
            <Section title="Pièces justificatives" description="Les liens de consultation sont valables 5 minutes ; chaque consultation est journalisée.">
              {!allAccepted && s.status === 'PENDING' ? <Alert tone="warning">Pièces obligatoires : {s.requiredDocuments.map((t) => DOCUMENT_LABELS[t] ?? t).join(', ')}.</Alert> : null}
              <Card className="divide-y divide-line">
                {s.documents.length === 0 ? <p className="p-5 text-sm text-muted">Aucune pièce.</p> : s.documents.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                    <span className="flex-1 font-medium">{DOCUMENT_LABELS[d.documentType] ?? d.documentType}<span className="block text-xs text-muted">{dateFr(d.createdAt)} · {d.mime} · {Math.ceil(d.sizeBytes / 1024)} Ko · contrôle : {d.scanStatus}</span></span>
                    {d.downloadUrl && d.scanStatus === 'CLEAN' ? <a href={d.downloadUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary-700 underline">Consulter<ExternalLink className="size-3.5" aria-hidden /></a> : null}
                    <StatusPill map={DOC_REVIEW_STATUS} status={d.reviewStatus} />
                    {d.reviewStatus === 'PENDING' && d.scanStatus === 'CLEAN' && can('sellers:approve') ? (
                      <>
                        <ActionDialog label="Accepter" title={`Accepter : ${DOCUMENT_LABELS[d.documentType] ?? d.documentType}`} confirmLabel="Accepter" success="Pièce acceptée"
                          onSubmit={async () => { await api(`/admin/sellers/${id}/documents/${d.id}/review`, { method: 'POST', body: { decision: 'ACCEPTED' } }); await res.reload(); }} />
                        <ActionDialog label="Refuser" variant="ghost" destructive title="Refuser la pièce" confirmLabel="Refuser" success="Pièce refusée"
                          fields={[{ name: 'note', label: 'Motif (communiqué au vendeur)', type: 'textarea', required: true, minLength: 10 }]}
                          onSubmit={async (v) => { await api(`/admin/sellers/${id}/documents/${d.id}/review`, { method: 'POST', body: { decision: 'REJECTED', note: v.note } }); await res.reload(); }} />
                      </>
                    ) : null}
                    {d.reviewNote ? <span className="w-full text-xs text-danger">Motif : {d.reviewNote}</span> : null}
                  </div>
                ))}
              </Card>
            </Section>
            {can('finance:read') && s.status !== 'DRAFT' ? <Section title="Portefeuille"><SellerWallet id={id} /></Section> : null}
          </div>
        );
      }}
    </Loaded>
  );
}

export default function Page() {
  return <RequirePermission perm="sellers:read"><Seller /></RequirePermission>;
}
