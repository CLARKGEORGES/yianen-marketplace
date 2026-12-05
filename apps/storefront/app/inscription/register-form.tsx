'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card } from '@yianen/ui';
import { Field, fieldErrors, safeReturn } from '@/components/form';
import { useAuth } from '@/lib/auth';
import { errorMessage, parse, rawRequest } from '@/lib/client-api';

/** Inscription en deux temps : compte puis code de vérification (SMS ou e-mail), puis connexion automatique. */
export function RegisterForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const { login } = useAuth();
  const pending = sp.get('verifier');
  const [step, setStep] = useState<'form' | 'code'>(pending ? 'code' : 'form');
  const [f, setF] = useState({ firstName: '', lastName: '', phone: '', email: '', password: '' });
  const [identifier, setIdentifier] = useState(pending ?? '');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const register = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    try {
      await parse(await rawRequest('/auth/register', { method: 'POST', body: { firstName: f.firstName, lastName: f.lastName, password: f.password, ...(f.phone ? { phone: f.phone } : {}), ...(f.email ? { email: f.email } : {}) } }));
      setIdentifier(f.phone || f.email);
      setStep('code');
      setInfo(`Un code à 6 chiffres vient d’être envoyé ${f.phone ? 'par SMS' : 'par e-mail'}.`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await parse(await rawRequest('/auth/verify', { method: 'POST', body: { identifier, code } }));
      if (f.password) {
        await login(identifier, f.password);
        router.push(safeReturn(sp.get('retour')));
      } else {
        router.push(`/connexion?retour=${encodeURIComponent(safeReturn(sp.get('retour')))}`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      await parse(await rawRequest('/auth/otp', { method: 'POST', body: { identifier, purpose: 'VERIFY' } }));
      setInfo('Si ce compte existe, un nouveau code a été envoyé.');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Card className="mx-auto w-full max-w-md p-6">
      <h1 className="mb-4 text-2xl font-bold text-primary-900">{step === 'form' ? 'Créer un compte' : 'Vérifier mon compte'}</h1>
      {error ? <Alert tone="danger" title="Opération impossible" className="mb-4">{error}</Alert> : null}
      {info ? <Alert tone="info" className="mb-4">{info}</Alert> : null}
      {step === 'form' ? (
        <form onSubmit={register} className="flex flex-col gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Prénom" autoComplete="given-name" required value={f.firstName} onChange={set('firstName')} error={errors.firstName} />
            <Field label="Nom" autoComplete="family-name" required value={f.lastName} onChange={set('lastName')} error={errors.lastName} />
          </div>
          <Field label="Téléphone" type="tel" inputMode="tel" autoComplete="tel" placeholder="07 07 12 34 56" value={f.phone} onChange={set('phone')} error={errors.phone} hint="Orange, MTN ou Moov — pour le suivi de vos livraisons" />
          <Field label="E-mail (facultatif si téléphone)" type="email" autoComplete="email" value={f.email} onChange={set('email')} error={errors.email} />
          <Field label="Mot de passe" type="password" autoComplete="new-password" required value={f.password} onChange={set('password')} error={errors.password} hint="10 caractères minimum, avec lettres et chiffres" />
          <Button type="submit" size="lg" loading={busy} disabled={!f.firstName || !f.lastName || !f.password || (!f.phone && !f.email)}>Créer mon compte</Button>
          <p className="text-sm">Déjà inscrit ? <Link href="/connexion" className="font-semibold text-primary-700 hover:underline">Se connecter</Link></p>
        </form>
      ) : (
        <form onSubmit={verify} className="flex flex-col gap-4" noValidate>
          {!pending || f.password ? null : <p className="text-sm text-ink-soft">Votre compte n’est pas encore vérifié. Saisissez le code reçu, ou demandez-en un nouveau.</p>}
          <Field label="Code reçu" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6}>Valider</Button>
          <Button type="button" variant="link" onClick={resend}>Renvoyer un code</Button>
        </form>
      )}
    </Card>
  );
}
