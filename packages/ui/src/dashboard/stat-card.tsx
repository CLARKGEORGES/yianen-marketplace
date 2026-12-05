import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react';
import { Card } from '../primitives/card';
import { Skeleton } from '../primitives/skeleton';
import { cn } from '../lib/cn';

/** Indicateur clé. `deltaPercent` : variation vs période précédente ; `positiveIsGood` inverse la couleur (ex. taux de retour). */
export function StatCard({ label, value, hint, deltaPercent, positiveIsGood = true, icon: Icon, loading }: {
  label: string; value: string; hint?: string; deltaPercent?: number | null; positiveIsGood?: boolean; icon?: LucideIcon; loading?: boolean;
}) {
  const good = deltaPercent == null ? null : (deltaPercent >= 0) === positiveIsGood;
  return (
    <Card className="flex flex-col gap-2 p-5" aria-busy={loading || undefined}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted">{label}</p>
        {Icon ? <span className="flex size-9 items-center justify-center rounded-full bg-primary-50 text-primary-700"><Icon className="size-4.5" aria-hidden /></span> : null}
      </div>
      {loading ? <Skeleton className="h-8 w-32" /> : <p className="text-2xl font-extrabold tracking-tight text-ink">{value}</p>}
      {deltaPercent != null && !loading ? (
        <p className={cn('inline-flex items-center gap-1 text-xs font-semibold', good ? 'text-success' : 'text-danger')}>
          {deltaPercent >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
          <span>{deltaPercent >= 0 ? '+' : ''}{deltaPercent.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</span>
          <span className="font-normal text-muted">{hint ?? 'vs période précédente'}</span>
        </p>
      ) : hint && !loading ? <p className="text-xs text-muted">{hint}</p> : null}
    </Card>
  );
}
