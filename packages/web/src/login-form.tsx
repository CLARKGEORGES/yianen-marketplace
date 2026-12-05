'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Card, Logo } from '@yianen/ui';
import { useAuth, type PublicUser } from './auth';
import { errorMessage } from './client-api';
import { Field, safeReturn } from './form';

/**
 * Connexion des espaces vendeur et administration. `accept` refuse un compte sans les droits de l'espace
 * (la session ouverte est alors fermée aussitôt). L'API reste seule juge des permissions.
 */
export function LoginForm({ product, home, accept, refusal, footer }: {
  product: string; home: string; accept?: (u: PublicUser) => boolean; refusal?: string; footer?: ReactNode;
}) {
  const { login, logout } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      const u = await login(String(f.get('identifier') ?? '').trim(), String(f.get('password') ?? ''));
      if (accept && !accept(u)) {
        await logout();
        setError(refusal ?? 'Ce compte n’a pas accès à cet espace.');
        return;
      }
      router.replace(safeReturn(params.get('retour'), home));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <Logo />
          <h1 className="text-lg font-bold">{product}</h1>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field name="identifier" label="E-mail ou téléphone" autoComplete="username" required />
          <Field name="password" label="Mot de passe" type="password" autoComplete="current-password" required />
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button type="submit" block loading={pending}>Se connecter</Button>
        </form>
        {footer ? <div className="mt-4 text-center text-sm text-muted">{footer}</div> : null}
      </Card>
    </div>
  );
}
