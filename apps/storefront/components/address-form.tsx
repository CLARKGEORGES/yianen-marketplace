'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Alert, Button, Checkbox, Label, Select } from '@yianen/ui';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/client-api';
import type { Address, DeliveryLocation } from '@/lib/types';
import { Field, fieldErrors } from './form';

let locationsCache: Promise<DeliveryLocation[]> | null = null;
const loadLocations = () => (locationsCache ??= fetch('/v1/public/delivery-locations').then((r) => (r.ok ? r.json() : [])) as Promise<DeliveryLocation[]>);

/** Adresse de livraison : uniquement les communes desservies par YIANEN. */
export function AddressForm({ initial, onSaved, onCancel }: { initial?: Address; onSaved: (a: Address) => void; onCancel?: () => void }) {
  const { api } = useAuth();
  const id = useId();
  const [locations, setLocations] = useState<DeliveryLocation[]>([]);
  const [f, setF] = useState({
    label: initial?.label ?? '', recipientName: initial?.recipientName ?? '', phone: initial?.phone ?? '', locationId: initial?.location.id ?? '',
    street: initial?.street ?? '', landmark: initial?.landmark ?? '', isDefault: initial?.isDefault ?? false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadLocations().then(setLocations).catch(() => setLocations([])); }, []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    const body = { recipientName: f.recipientName, phone: f.phone, locationId: f.locationId, street: f.street, isDefault: f.isDefault, ...(f.label ? { label: f.label } : {}), ...(f.landmark ? { landmark: f.landmark } : {}) };
    try {
      const saved = await api<Address>(initial ? `/me/addresses/${initial.id}` : '/me/addresses', { method: initial ? 'PUT' : 'POST', body });
      onSaved(saved);
    } catch (err) {
      setErrors(fieldErrors(err)); setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom du destinataire" autoComplete="name" required value={f.recipientName} onChange={set('recipientName')} error={errors.recipientName} />
        <Field label="Téléphone du destinataire" type="tel" autoComplete="tel" required value={f.phone} onChange={set('phone')} error={errors.phone} hint="Le livreur vous appellera à ce numéro" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-loc`}>Commune</Label>
        <Select id={`${id}-loc`} required value={f.locationId} onChange={set('locationId')} aria-invalid={errors.locationId ? true : undefined}>
          <option value="">Choisissez votre commune</option>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </Select>
        {errors.locationId ? <p className="text-sm text-danger">{errors.locationId}</p> : null}
      </div>
      <Field label="Quartier, rue, immeuble" autoComplete="street-address" required value={f.street} onChange={set('street')} error={errors.street} />
      <Field label="Point de repère (facultatif)" value={f.landmark} onChange={set('landmark')} error={errors.landmark} hint="Ex. : en face de la pharmacie" />
      <Field label="Nom de l’adresse (facultatif)" placeholder="Maison, Bureau…" value={f.label} onChange={set('label')} error={errors.label} />
      <div className="flex items-center gap-2">
        <Checkbox id={`${id}-def`} checked={f.isDefault} onCheckedChange={(c) => setF({ ...f, isDefault: c === true })} />
        <Label htmlFor={`${id}-def`} className="font-normal">Adresse par défaut</Label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={!f.recipientName || !f.phone || !f.locationId || !f.street}>Enregistrer l’adresse</Button>
        {onCancel ? <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button> : null}
      </div>
    </form>
  );
}
