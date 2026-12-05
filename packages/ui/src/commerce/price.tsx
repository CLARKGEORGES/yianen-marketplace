import { formatXof } from '@yianen/utils';
import { Star } from 'lucide-react';
import { cn } from '../lib/cn';

/** Pourcentage de réduction entier (arrondi inférieur, jamais surévalué). Montants en chaînes décimales. */
export function discountPercent(price: string, compareAt?: string | null): number | null {
  if (!compareAt) return null;
  const p = Math.round(Number(price) * 100);
  const c = Math.round(Number(compareAt) * 100);
  if (!(c > p) || p < 0) return null;
  return Math.floor(((c - p) * 100) / c);
}

export function Price({ amount, compareAt, size = 'md', className }: {
  amount: string; compareAt?: string | null; size?: 'sm' | 'md' | 'lg'; className?: string;
}) {
  const pct = discountPercent(amount, compareAt);
  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-2', className)}>
      <span className={cn('font-extrabold text-ink', { sm: 'text-sm', md: 'text-base', lg: 'text-2xl' }[size])}>
        {pct !== null ? <span className="sr-only">Prix promotionnel : </span> : null}
        {formatXof(amount)}
      </span>
      {pct !== null && compareAt ? (
        <span className="text-xs text-muted line-through">
          <span className="sr-only">au lieu de </span>{formatXof(compareAt)}
        </span>
      ) : null}
    </div>
  );
}

export function Rating({ value, count, size = 'sm', className }: { value: number; count?: number; size?: 'sm' | 'md'; className?: string }) {
  const clamped = Math.max(0, Math.min(5, value));
  const label = `Note : ${clamped.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} sur 5${count !== undefined ? ` (${count} avis)` : ''}`;
  return (
    <span className={cn('inline-flex items-center gap-1', className)} role="img" aria-label={label}>
      <span className="relative inline-flex" aria-hidden>
        <span className="flex text-line-strong">{[0, 1, 2, 3, 4].map((i) => <Star key={i} className={size === 'sm' ? 'size-3.5' : 'size-5'} fill="currentColor" strokeWidth={0} />)}</span>
        <span className="absolute inset-0 flex overflow-hidden text-accent-500" style={{ width: `${(clamped / 5) * 100}%` }}>
          {[0, 1, 2, 3, 4].map((i) => <Star key={i} className={cn('shrink-0', size === 'sm' ? 'size-3.5' : 'size-5')} fill="currentColor" strokeWidth={0} />)}
        </span>
      </span>
      {count !== undefined ? <span aria-hidden className="text-xs text-muted">({count})</span> : null}
    </span>
  );
}
