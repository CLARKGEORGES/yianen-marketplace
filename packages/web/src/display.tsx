'use client';
import type { ReactNode } from 'react';
import { Badge, Card, cn, ErrorState, Spinner } from '@yianen/ui';
import type { StatusMap } from './labels';
import type { Resource } from './use-resource';

/** Pastille de statut à partir d'une table de libellés (statut inconnu : affiché tel quel). */
export function StatusPill({ map, status }: { map: StatusMap; status: string }) {
  const [label, tone] = map[status] ?? [status, 'neutral' as const];
  return <Badge tone={tone}>{label}</Badge>;
}

/** Bloc de page avec titre, description et actions. */
export function Section({ title, description, actions, children, className }: { title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-4', className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            {title ? <h2 className="text-base font-bold">{title}</h2> : null}
            {description ? <p className="text-sm text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Liste « libellé : valeur ». */
export function Details({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return (
    <Card className={cn('p-5', className)}>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {items.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{k}</dt>
            <dd className="text-sm text-ink">{v ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Affiche une ressource : chargement, erreur avec relance, puis le contenu. */
export function Loaded<T>({ resource, children }: { resource: Resource<T>; children: (data: T) => ReactNode }) {
  if (resource.status === 'error' && resource.data === undefined) return <ErrorState title="Impossible de charger les données" onRetry={() => void resource.reload()} />;
  if (resource.data === undefined) return <div className="flex justify-center py-12"><Spinner label="Chargement…" /></div>;
  return <>{children(resource.data)}</>;
}

/** Filtres en pastilles (liens d'état local). */
export function FilterChips({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn('h-9 rounded-full border px-3 text-sm font-medium cursor-pointer', value === o.value ? 'border-primary-700 bg-primary-700 text-white' : 'border-line-strong bg-surface hover:bg-subtle')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
