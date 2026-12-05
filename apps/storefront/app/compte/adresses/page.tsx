'use client';
import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, ConfirmDialog, Spinner, toast } from '@yianen/ui';
import { AddressForm } from '@/components/address-form';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/client-api';
import type { Address } from '@/lib/types';

export default function AddressesPage() {
  const { api } = useAuth();
  const [list, setList] = useState<Address[] | null>(null);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<Address | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Address[]>('/me/addresses').then(setList).catch((e) => setError(errorMessage(e)));
  useEffect(() => { void load(); }, []);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!list) return <Spinner label="Chargement…" />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-primary-900">Mes adresses</h1>
        {editing ? null : <Button onClick={() => setEditing('new')}>Ajouter une adresse</Button>}
      </div>
      {editing ? (
        <Card className="p-5"><AddressForm initial={editing === 'new' ? undefined : editing} onSaved={async () => { setEditing(null); await load(); toast.success('Adresse enregistrée'); }} onCancel={() => setEditing(null)} /></Card>
      ) : null}
      {!list.length && !editing ? <p className="text-muted">Aucune adresse enregistrée.</p> : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.map((a) => (
          <li key={a.id}>
            <Card className="flex h-full flex-col gap-2 p-4 text-sm">
              <div className="flex items-center gap-2"><span className="font-semibold">{a.label || a.recipientName}</span>{a.isDefault ? <Badge tone="success">Par défaut</Badge> : null}</div>
              <p>{a.recipientName} · {a.phone}<br />{a.street}, {a.location.name}{a.landmark ? ` (${a.landmark})` : ''}</p>
              <div className="mt-auto flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(a)}>Modifier</Button>
                <Button size="sm" variant="ghost" onClick={() => setToDelete(a)}>Supprimer</Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Supprimer cette adresse ?" confirmLabel="Supprimer"
        onConfirm={async () => { try { await api(`/me/addresses/${toDelete!.id}`, { method: 'DELETE' }); setToDelete(null); await load(); } catch (e) { toast.error(errorMessage(e)); } }} />
    </div>
  );
}
