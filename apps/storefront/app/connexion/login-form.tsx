'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card } from '@yianen/ui';
import { Field, safeReturn } from '@/components/form';
import { useAuth } from '@/lib/auth';
import { ApiError, errorMessage } from '@/lib/client-api';

export function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const back = safeReturn(sp.get('retour'));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(identifier.trim(), password);
      router.push(back);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_NOT_VERIFIED') {
        router.push(`/inscription?verifier=${encodeURIComponent(identifier.trim())}`);
        return;
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mx-auto w-full max-w-md p-6">
      <h1 className="mb-4 text-2xl font-bold text-primary-900">Connexion</h1>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error ? <Alert tone="danger" title="Connexion impossible">{error}</Alert> : null}
        <Field label="E-mail ou téléphone" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        <Field label="Mot de passe" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" size="lg" loading={busy} disabled={!identifier || !password}>Se connecter</Button>
      </form>
      <div className="mt-4 flex flex-col gap-2 text-sm">
        <Link href="/mot-de-passe" className="text-primary-700 hover:underline">Mot de passe oublié ?</Link>
        <p>Pas encore de compte ? <Link href={`/inscription${back !== '/compte' ? `?retour=${encodeURIComponent(back)}` : ''}`} className="font-semibold text-primary-700 hover:underline">Créer un compte</Link></p>
      </div>
    </Card>
  );
}
