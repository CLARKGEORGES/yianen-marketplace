import { cn } from './lib/cn';

export type ServiceStatus = 'up' | 'down' | 'unknown';

const STYLES: Record<ServiceStatus, string> = {
  up: 'bg-success/15 text-success',
  down: 'bg-danger/15 text-danger',
  unknown: 'bg-black/5 text-muted',
};
const LABELS: Record<ServiceStatus, string> = { up: 'Opérationnel', down: 'Indisponible', unknown: 'Inconnu' };

/** Badge d'état (role="status" pour les lecteurs d'écran). */
export function StatusBadge({ status, label }: { status: ServiceStatus; label: string }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium', STYLES[status])}>
      <span aria-hidden className="size-2 rounded-full bg-current" />
      {label} : {LABELS[status]}
    </span>
  );
}
