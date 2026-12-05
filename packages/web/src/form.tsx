'use client';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Input, Label, Select, Textarea } from '@yianen/ui';
import { ApiError } from './client-api';

/** Erreurs de champ renvoyées par l'API (422 : details = [{ path, message }]). */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || !Array.isArray(e.details)) return {};
  return Object.fromEntries((e.details as { path: string; message: string }[]).map((d) => [d.path, d.message]));
}

function Wrap({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p id={`${id}-h`} className="text-xs text-muted">{hint}</p> : null}
      {error ? <p id={`${id}-e`} className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}
const describe = (id: string, error?: string, hint?: ReactNode) => ({ 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-e` : hint ? `${id}-h` : undefined });

export function Field({ label, error, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: ReactNode }) {
  const id = useId();
  return <Wrap id={id} label={label} error={error} hint={hint}><Input id={id} {...describe(id, error, hint)} {...props} /></Wrap>;
}
export function TextareaField({ label, error, hint, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; hint?: ReactNode }) {
  const id = useId();
  return <Wrap id={id} label={label} error={error} hint={hint}><Textarea id={id} {...describe(id, error, hint)} {...props} /></Wrap>;
}
export function SelectField({ label, error, hint, options, placeholder, ...props }: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string; error?: string; hint?: ReactNode; options: { value: string; label: string }[]; placeholder?: string;
}) {
  const id = useId();
  return (
    <Wrap id={id} label={label} error={error} hint={hint}>
      <Select id={id} {...describe(id, error, hint)} {...props}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Select>
    </Wrap>
  );
}

/** Évite les redirections ouvertes : uniquement des chemins internes. */
export const safeReturn = (v: string | null, fallback = '/') => (v && v.startsWith('/') && !v.startsWith('//') ? v : fallback);

/** Valeurs d'un formulaire HTML (champs texte), espaces retirés ; champ vide → absent. */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new FormData(form).entries()) if (typeof v === 'string' && v.trim() !== '') out[k] = v.trim();
  return out;
}
