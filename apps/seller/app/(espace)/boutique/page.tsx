'use client';
import { ImagePlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Label, Switch, toast } from '@yianen/ui';
import { errorMessage, Field, fieldErrors, Loaded, Section, TextareaField, uploadPresigned, useAuth, useResource } from '@yianen/web';
import { useStorefrontUrl } from '@/lib/storefront-url';
import type { Store } from '@/lib/types';

function ImagePicker({ label, purpose, current, onUploaded }: { label: string; purpose: 'STORE_LOGO' | 'STORE_BANNER'; current: string | null; onUploaded: (key: string, preview: string) => void }) {
  const { api } = useAuth();
  const [preview, setPreview] = useState(current);
  const [pending, setPending] = useState(false);
  const pick = async (file: File) => {
    setPending(true);
    try {
      const r = await api<{ key: string; upload: { url: string; fields: Record<string, string> } }>('/seller/uploads', { method: 'POST', body: { purpose } });
      await uploadPresigned(r.upload, file);
      const url = URL.createObjectURL(file);
      setPreview(url);
      onUploaded(r.key, url);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      <div className="flex items-center gap-3">
        {preview ? <img src={preview} alt={label} className={purpose === 'STORE_LOGO' ? 'size-20 rounded-full object-cover' : 'h-20 w-48 rounded object-cover'} /> : <span className="flex size-20 items-center justify-center rounded bg-subtle text-xs text-muted">Aucune</span>}
        <label className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-line-strong px-3 text-sm font-semibold hover:bg-subtle ${pending ? 'pointer-events-none opacity-50' : ''}`}>
          <ImagePlus className="size-4" aria-hidden />{pending ? 'Envoi…' : 'Changer'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Changer ${label.toLowerCase()}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f); }} />
        </label>
      </div>
    </div>
  );
}

function StoreForm({ store, reload }: { store: Store; reload: () => Promise<void> }) {
  const { api } = useAuth();
  const [vacation, setVacation] = useState(store.status === 'VACATION');
  const [keys, setKeys] = useState<{ logoKey?: string; bannerKey?: string }>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const val = (k: string) => { const v = String(f.get(k) ?? '').trim(); return v || undefined; };
    setPending(true); setError(null); setErrors({});
    try {
      await api('/seller/store', { method: 'PATCH', body: { name: val('name'), description: val('description') ?? '', email: val('email'), phone: val('phone'), vacationMode: vacation, ...keys } });
      toast.success('Boutique mise à jour');
      await reload();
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
        <Field name="name" label="Nom de la boutique" required defaultValue={store.name} error={errors.name} />
        <Field name="phone" label="Téléphone" type="tel" defaultValue={store.phone ?? ''} error={errors.phone} />
        <Field name="email" label="E-mail" type="email" defaultValue={store.email ?? ''} error={errors.email} />
        <div className="sm:col-span-2"><TextareaField name="description" label="Présentation" rows={4} defaultValue={store.description ?? ''} error={errors.description} /></div>
        <ImagePicker label="Logo" purpose="STORE_LOGO" current={store.logoUrl} onUploaded={(k) => setKeys((s) => ({ ...s, logoKey: k }))} />
        <ImagePicker label="Bannière" purpose="STORE_BANNER" current={store.bannerUrl} onUploaded={(k) => setKeys((s) => ({ ...s, bannerKey: k }))} />
        <div className="flex items-center gap-3 sm:col-span-2">
          <Switch id="vacation" checked={vacation} onCheckedChange={setVacation} />
          <Label htmlFor="vacation">Mode vacances : la boutique reste visible mais n’accepte plus de commandes</Label>
        </div>
      </Card>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div><Button type="submit" loading={pending}>Enregistrer</Button></div>
    </form>
  );
}

export default function Page() {
  const res = useResource<Store>('/seller/store');
  const STOREFRONT = useStorefrontUrl();
  return (
    <Loaded resource={res}>
      {(s) => (
        <div className="flex max-w-4xl flex-col gap-6">
          <Section title={s.name} description={<>Adresse publique : <a className="text-primary-700 underline" href={`${STOREFRONT}/boutique/${s.slug}`} target="_blank" rel="noreferrer">{`/boutique/${s.slug}`}</a></>}>
            <StoreForm key={`${s.name}-${s.status}-${s.logoUrl}-${s.bannerUrl}`} store={s} reload={res.reload} />
          </Section>
        </div>
      )}
    </Loaded>
  );
}
