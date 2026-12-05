'use client';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button, type ButtonProps, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, toast } from '@yianen/ui';
import { errorMessage } from './client-api';
import { Field, fieldErrors, SelectField, TextareaField } from './form';

/** Bouton d'action asynchrone : chargement pendant l'appel (pas de double clic), message de succès ou d'erreur. */
export function AsyncButton({ onAction, success, children, ...props }: Omit<ButtonProps, 'onClick'> & { onAction: () => Promise<unknown>; success?: string; children: ReactNode }) {
  const [pending, setPending] = useState(false);
  return (
    <Button {...props} loading={pending} onClick={async () => {
      setPending(true);
      try {
        await onAction();
        if (success) toast.success(success);
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setPending(false);
      }
    }}>{children}</Button>
  );
}

export type ActionField =
  | { name: string; label: string; type?: 'text' | 'number' | 'date' | 'datetime-local' | 'tel'; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string; hint?: string; defaultValue?: string; inputMode?: 'numeric' | 'decimal' }
  | { name: string; label: string; type: 'textarea'; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string; hint?: string; defaultValue?: string }
  | { name: string; label: string; type: 'select'; required?: boolean; options: { value: string; label: string }[]; hint?: string; defaultValue?: string };

/**
 * Action qui demande confirmation et, au besoin, des informations (motif, référence, montant…).
 * Les erreurs de validation de l'API s'affichent sous les champs ; la fenêtre ne se ferme qu'en cas de succès.
 */
export function ActionDialog({ label, title, description, fields = [], confirmLabel, variant = 'secondary', size = 'sm', destructive, success, onSubmit, disabled }: {
  label: ReactNode; title: string; description?: ReactNode; fields?: ActionField[]; confirmLabel?: string; variant?: ButtonProps['variant']; size?: ButtonProps['size'];
  destructive?: boolean; success?: string; onSubmit: (values: Record<string, string>) => Promise<unknown>; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values: Record<string, string> = {};
    for (const [k, v] of new FormData(e.currentTarget).entries()) if (typeof v === 'string' && v.trim() !== '') values[k] = v.trim();
    setPending(true);
    setError(null);
    setErrors({});
    try {
      await onSubmit(values);
      setOpen(false);
      if (success) toast.success(success);
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <Button variant={variant} size={size} onClick={() => { setError(null); setErrors({}); setOpen(true); }} disabled={disabled}>{label}</Button>
      <Dialog open={open} onOpenChange={(o) => (!pending ? setOpen(o) : undefined)}>
        <DialogContent aria-describedby={description ? undefined : undefined}>
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              {description ? <DialogDescription>{description}</DialogDescription> : null}
            </DialogHeader>
            {fields.length || error ? (
              <DialogBody className="flex flex-col gap-4">
                {fields.map((f) => f.type === 'textarea'
                  ? <TextareaField key={f.name} name={f.name} label={f.label} required={f.required} minLength={f.minLength} maxLength={f.maxLength} placeholder={f.placeholder} hint={f.hint} defaultValue={f.defaultValue} error={errors[f.name]} rows={3} />
                  : f.type === 'select'
                    ? <SelectField key={f.name} name={f.name} label={f.label} required={f.required} options={f.options} hint={f.hint} defaultValue={f.defaultValue} error={errors[f.name]} />
                    : <Field key={f.name} name={f.name} label={f.label} type={f.type ?? 'text'} required={f.required} minLength={f.minLength} maxLength={f.maxLength} placeholder={f.placeholder} hint={f.hint} defaultValue={f.defaultValue} inputMode={f.inputMode} error={errors[f.name]} />)}
                {error ? <p role="alert" className="rounded-[var(--radius-md)] bg-danger-soft p-3 text-sm text-danger">{error}</p> : null}
              </DialogBody>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
              <Button type="submit" variant={destructive ? 'danger' : 'primary'} loading={pending}>{confirmLabel ?? title}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
