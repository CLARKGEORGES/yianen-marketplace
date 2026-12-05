'use client';
import { AlertOctagon, PackageSearch, RotateCw, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '../primitives/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../primitives/dialog';
import { cn } from '../lib/cn';

export function EmptyState({ icon: Icon = PackageSearch, title, description, action, className }: {
  icon?: LucideIcon; title: string; description?: ReactNode; action?: ReactNode; className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border border-dashed border-line-strong bg-surface px-6 py-12 text-center', className)}>
      <span className="flex size-14 items-center justify-center rounded-full bg-primary-50 text-primary-700"><Icon className="size-7" aria-hidden /></span>
      <h3 className="text-base font-bold text-ink">{title}</h3>
      {description ? <p className="max-w-sm text-sm text-muted">{description}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'Une erreur est survenue', description = 'Vérifiez votre connexion puis réessayez.', onRetry, retrying, className }: {
  title?: string; description?: ReactNode; onRetry?: () => void; retrying?: boolean; className?: string;
}) {
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border border-danger/30 bg-danger-soft px-6 py-10 text-center', className)}>
      <AlertOctagon className="size-8 text-danger" aria-hidden />
      <h3 className="text-base font-bold text-ink">{title}</h3>
      <p className="max-w-sm text-sm text-ink-soft">{description}</p>
      {onRetry ? <Button variant="secondary" onClick={onRetry} loading={retrying}><RotateCw aria-hidden />Réessayer</Button> : null}
    </div>
  );
}

/**
 * Confirmation d'une action sensible. Le bouton reste en chargement pendant `onConfirm`
 * (pas de double clic) ; la modale ne se ferme qu'en cas de succès.
 */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', destructive, onConfirm }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: ReactNode;
  confirmLabel?: string; cancelLabel?: string; destructive?: boolean; onConfirm: () => Promise<void> | void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'L’action a échoué.');
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (!pending ? onOpenChange(o) : undefined)}>
      <DialogContent role="alertdialog" hideClose>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {error ? <p role="alert" className="mx-6 rounded-[var(--radius-md)] bg-danger-soft p-3 text-sm text-danger">{error}</p> : null}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>{cancelLabel}</Button>
          <Button variant={destructive ? 'danger' : 'primary'} onClick={confirm} loading={pending}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
