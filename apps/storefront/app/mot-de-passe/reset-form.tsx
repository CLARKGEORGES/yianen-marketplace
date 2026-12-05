'use client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card } from '@yianen/ui';
import { Field, fieldErrors } from '@/components/form';
import { errorMessage, parse, rawRequest } from '@/lib/client-api';

export function ResetForm() {
  const router = useRouter();
  const [step, setStep] = useState<'ask' | 'reset'>('ask');
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await parse(await rawRequest('/auth/otp', { method: 'POST', body: { identifier: identifier.trim(), purpose: 'PASSWORD_RESET' } }));
      setStep('reset');
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const reset = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    try {
      await parse(await rawRequest('/auth/password/reset', { method: 'POST', body: { identifier: identifier.trim(), code, newPassword: password } }));
      router.push('/connexion');
    } catch (err) { setErrors(fieldErrors(err)); setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <Card className="mx-auto w-full max-w-md p-6">
      <h1 className="mb-4 text-2xl font-bold text-primary-900">Mot de passe oublié</h1>
      {error ? <Alert tone="danger" className="mb-4">{error}</Alert> : null}
      {step === 'ask' ? (
        <form onSubmit={ask} className="flex flex-col gap-4" noValidate>
          <Field label="E-mail ou téléphone du compte" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
          <Button type="submit" size="lg" loading={busy} disabled={!identifier}>Recevoir un code</Button>
        </form>
      ) : (
        <form onSubmit={reset} className="flex flex-col gap-4" noValidate>
          <Alert tone="info">Si un compte correspond, un code à 6 chiffres vient d’être envoyé.</Alert>
          <Field label="Code reçu" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Field label="Nouveau mot de passe" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={errors.newPassword} />
          <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6 || !password}>Changer mon mot de passe</Button>
        </form>
      )}
    </Card>
  );
}
