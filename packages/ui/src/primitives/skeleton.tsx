import type { HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

/** Zone de chargement. Le conteneur parent porte aria-busy ; le squelette est ignoré par les lecteurs d'écran. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('animate-pulse rounded-[var(--radius-md)] bg-line', className)} {...props} />;
}

export function Spinner({ className, label = 'Chargement…' }: { className?: string; label?: string }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-sm text-muted', className)}>
      <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-line-strong border-t-primary-700" />
      {label}
    </span>
  );
}
