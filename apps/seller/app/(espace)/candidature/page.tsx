'use client';
import { FileUp, Send, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, toast } from '@yianen/ui';
import {
  AsyncButton, dateFr, DOC_REVIEW_STATUS, DOCUMENT_LABELS, errorMessage, Field, fieldErrors, formValues, SelectField, Section, SELLER_STATUS,
  StatusPill, TextareaField, uploadPresigned, useAuth, useResource,
} from '@yianen/web';
import { useSeller } from '@/components/seller-shell';
import { nest } from '@/lib/nest';
import type { Application, Location } from '@/lib/types';

const EDITABLE = ['DRAFT', 'NEEDS_COMPLETION'];
const ACCEPT = 'application/pdf,image/jpeg,image/png';

function ApplicationForm({ app, onSaved }: { app: Application | null; onSaved: () => Promise<void> }) {
  const { api } = useAuth();
  const locations = useResource<Location[]>('/public/delivery-locations');
  const [type, setType] = useState(app?.type ?? 'INDIVIDUAL');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true); setError(null); setErrors({});
    try {
      await api('/seller/application', { method: 'PUT', body: nest(formValues(e.currentTarget)) });
      toast.success('Candidature enregistrée');
      await onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <SelectField name="type" label="Forme" value={type} onChange={(e) => setType(e.target.value as 'INDIVIDUAL' | 'COMPANY')}
          options={[{ value: 'INDIVIDUAL', label: 'Particulier / entreprise individuelle' }, { value: 'COMPANY', label: 'Société' }]} />
        <Field name="legalName" label="Nom légal" required defaultValue={app?.legalName} error={errors.legalName} />
        <Field name="tradeName" label="Nom commercial (facultatif)" defaultValue={app?.tradeName ?? ''} error={errors.tradeName} />
        <Field name="rccm" label={type === 'COMPANY' ? 'RCCM' : 'RCCM (facultatif)'} required={type === 'COMPANY'} defaultValue={app?.rccm ?? ''} error={errors.rccm} />
        <Field name="taxId" label="Compte contribuable (facultatif)" defaultValue={app?.taxId ?? ''} error={errors.taxId} />
      </Card>
      <Section title="Boutique">
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <Field name="store.name" label="Nom de la boutique" required defaultValue={app?.store?.name} error={errors['store.name']} />
          <Field name="store.phone" label="Téléphone de la boutique (facultatif)" type="tel" defaultValue={app?.store?.phone ?? ''} error={errors['store.phone']} />
          <Field name="store.email" label="E-mail de la boutique (facultatif)" type="email" defaultValue={app?.store?.email ?? ''} error={errors['store.email']} />
          <div className="sm:col-span-2"><TextareaField name="store.description" label="Présentation (facultatif)" rows={3} defaultValue={app?.store?.description ?? ''} error={errors['store.description']} /></div>
        </Card>
      </Section>
      <Section title="Adresse de collecte" description="Nos livreurs récupèrent vos colis à cette adresse.">
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <SelectField name="pickup.locationId" label="Commune" required placeholder="Choisir…" defaultValue={app?.pickup?.locationId ?? ''} error={errors['pickup.locationId']}
            options={(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))} />
          <Field name="pickup.street" label="Quartier, rue" required defaultValue={app?.pickup?.street} error={errors['pickup.street']} />
          <Field name="pickup.landmark" label="Repère (facultatif)" defaultValue={app?.pickup?.landmark ?? ''} error={errors['pickup.landmark']} />
          <Field name="pickup.recipientName" label="Personne à contacter" required defaultValue={app?.pickup?.recipientName} error={errors['pickup.recipientName']} />
          <Field name="pickup.phone" label="Téléphone du contact" type="tel" required defaultValue={app?.pickup?.phone} error={errors['pickup.phone']} />
        </Card>
      </Section>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div><Button type="submit" loading={pending}>Enregistrer la candidature</Button></div>
    </form>
  );
}

function Documents({ app, editable, onChange }: { app: Application; editable: boolean; onChange: () => Promise<void> }) {
  const { api } = useAuth();
  const [docType, setDocType] = useState(app.requiredDocuments.find((t) => !app.documents.some((d) => d.documentType === t && d.reviewStatus !== 'REJECTED')) ?? 'OTHER');
  const [pending, setPending] = useState(false);
  const upload = async (file: File) => {
    setPending(true);
    try {
      const r = await api<{ documentId: string; upload: { url: string; fields: Record<string, string> } }>('/seller/application/documents', { method: 'POST', body: { documentType: docType } });
      await uploadPresigned(r.upload, file);
      await api(`/seller/application/documents/${r.documentId}/confirm`, { method: 'POST' });
      toast.success('Pièce envoyée et vérifiée');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(false);
      await onChange();
    }
  };
  const missing = app.requiredDocuments.filter((t) => !app.documents.some((d) => d.documentType === t && d.reviewStatus !== 'REJECTED' && d.scanStatus === 'CLEAN'));
  return (
    <Section title="Pièces justificatives" description="PDF, JPEG ou PNG, 10 Mo maximum. Chaque fichier est contrôlé (type réel, antivirus).">
      {missing.length ? <Alert tone="warning" title="Pièces obligatoires manquantes">{missing.map((t) => DOCUMENT_LABELS[t] ?? t).join(', ')}</Alert> : null}
      <Card className="divide-y divide-line">
        {app.documents.length === 0 ? <p className="p-5 text-sm text-muted">Aucune pièce envoyée.</p> : app.documents.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
            <span className="flex-1 font-medium">{DOCUMENT_LABELS[d.documentType] ?? d.documentType}<span className="block text-xs text-muted">{dateFr(d.createdAt)} · {Math.ceil(d.sizeBytes / 1024)} Ko</span></span>
            {d.scanStatus !== 'CLEAN' ? <Badge tone={d.scanStatus === 'PENDING' ? 'neutral' : 'danger'}>{d.scanStatus === 'PENDING' ? 'Contrôle en cours' : 'Fichier refusé'}</Badge> : null}
            <StatusPill map={DOC_REVIEW_STATUS} status={d.reviewStatus} />
            {d.reviewNote ? <span className="w-full text-xs text-danger">Motif : {d.reviewNote}</span> : null}
            {editable && d.reviewStatus !== 'ACCEPTED' ? (
              <AsyncButton variant="ghost" size="sm" aria-label={`Retirer ${DOCUMENT_LABELS[d.documentType] ?? d.documentType}`} success="Pièce retirée"
                onAction={async () => { await api(`/seller/application/documents/${d.id}`, { method: 'DELETE' }); await onChange(); }}><Trash2 aria-hidden /></AsyncButton>
            ) : null}
          </div>
        ))}
      </Card>
      {editable ? (
        <Card className="flex flex-wrap items-end gap-3 p-4">
          <div className="min-w-56 flex-1"><SelectField label="Type de pièce" value={docType} onChange={(e) => setDocType(e.target.value)} options={Object.entries(DOCUMENT_LABELS).map(([value, label]) => ({ value, label }))} /></div>
          <label className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] bg-primary-700 px-4 text-sm font-semibold text-white hover:bg-primary-800 ${pending ? 'pointer-events-none opacity-50' : ''}`}>
            <FileUp className="size-4" aria-hidden />{pending ? 'Envoi…' : 'Choisir un fichier'}
            <input type="file" accept={ACCEPT} className="sr-only" disabled={pending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          </label>
        </Card>
      ) : null}
    </Section>
  );
}

export default function Page() {
  const { api, reloadUser } = useAuth();
  const { application, reloadApplication, approved } = useSeller();
  const app = application;
  const editable = !app || EDITABLE.includes(app.status);
  const reload = async () => { await reloadApplication(); };
  return (
    <div className="flex max-w-4xl flex-col gap-8">
      {app ? (
        <Card className="flex flex-wrap items-center gap-3 p-5">
          <span className="text-sm text-muted">Statut du dossier</span>
          <StatusPill map={SELLER_STATUS} status={app.status} />
          {app.submittedAt ? <span className="text-sm text-muted">Soumis le {dateFr(app.submittedAt)}</span> : null}
          {app.statusReason ? <p className="w-full text-sm"><strong>Message de YIANEN :</strong> {app.statusReason}</p> : null}
          {app.status === 'PENDING' ? <p className="w-full text-sm text-muted">Votre dossier est en cours d’examen. Vous serez notifié de la décision.</p> : null}
          {app.status === 'APPROVED' && !approved ? (
            <AsyncButton size="sm" onAction={reloadUser}>Accéder à mon espace vendeur</AsyncButton>
          ) : null}
        </Card>
      ) : (
        <Alert tone="info" title="Devenez vendeur sur YIANEN">Renseignez votre activité et votre adresse de collecte, joignez vos pièces, puis soumettez le dossier. L’équipe YIANEN le vérifie avant d’ouvrir votre boutique.</Alert>
      )}
      {editable ? <ApplicationForm app={app} onSaved={reload} /> : null}
      {app ? <Documents app={app} editable={editable} onChange={reload} /> : null}
      {app && editable ? (
        <div>
          <AsyncButton size="lg" success="Dossier soumis : il sera examiné par l’équipe YIANEN"
            onAction={async () => {
              try { await api('/seller/application/submit', { method: 'POST' }); } finally { await reload(); }
            }}><Send aria-hidden />Soumettre mon dossier</AsyncButton>
        </div>
      ) : null}
      {app?.status === 'REJECTED' ? <Alert tone="danger">Dossier refusé. Vous pourrez déposer une nouvelle candidature après le délai prévu par les conditions vendeur.</Alert> : null}
    </div>
  );
}
