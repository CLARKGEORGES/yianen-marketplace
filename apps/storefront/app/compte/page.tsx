'use client';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, toast } from '@yianen/ui';
import { Field, fieldErrors } from '@/components/form';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/client-api';

export default function ProfilePage() {
  const { user, api, reloadUser } = useAuth();
  const [names, setNames] = useState({ firstName: user?.firstName ?? '', lastName: user?.lastName ?? '' });
  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'names' | 'pwd' | null>(null);

  const saveNames = async (e: FormEvent) => {
    e.preventDefault(); setBusy('names');
    try { await api('/me', { method: 'PATCH', body: names }); await reloadUser(); toast.success('Profil mis à jour'); }
    catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
  };
  const savePwd = async (e: FormEvent) => {
    e.preventDefault(); setBusy('pwd'); setErrors({});
    try { await api('/me/password', { method: 'POST', body: pwd }); setPwd({ currentPassword: '', newPassword: '' }); toast.success('Mot de passe modifié'); }
    catch (err) { setErrors(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setBusy(null); }
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary-900">Mon profil</h1>
      <Card className="p-5">
        <dl className="mb-4 grid gap-1 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted">Téléphone</dt><dd>{user?.phone ?? '—'}{user?.phone && !user.phoneVerified ? ' (non vérifié)' : ''}</dd>
          <dt className="text-muted">E-mail</dt><dd>{user?.email ?? '—'}{user?.email && !user.emailVerified ? ' (non vérifié)' : ''}</dd>
        </dl>
        <form onSubmit={saveNames} className="grid gap-4 sm:grid-cols-2">
          <Field label="Prénom" value={names.firstName} onChange={(e) => setNames({ ...names, firstName: e.target.value })} />
          <Field label="Nom" value={names.lastName} onChange={(e) => setNames({ ...names, lastName: e.target.value })} />
          <div><Button type="submit" loading={busy === 'names'} disabled={!names.firstName || !names.lastName}>Enregistrer</Button></div>
        </form>
      </Card>
      <Card className="p-5">
        <h2 className="mb-3 text-lg font-semibold">Changer de mot de passe</h2>
        <form onSubmit={savePwd} className="flex max-w-md flex-col gap-4">
          <Field label="Mot de passe actuel" type="password" autoComplete="current-password" value={pwd.currentPassword} onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })} error={errors.currentPassword} />
          <Field label="Nouveau mot de passe" type="password" autoComplete="new-password" value={pwd.newPassword} onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })} error={errors.newPassword} hint="10 caractères minimum, avec lettres et chiffres" />
          <Alert tone="info">Vos autres appareils seront déconnectés.</Alert>
          <div><Button type="submit" loading={busy === 'pwd'} disabled={!pwd.currentPassword || !pwd.newPassword}>Modifier</Button></div>
        </form>
      </Card>
    </div>
  );
}
