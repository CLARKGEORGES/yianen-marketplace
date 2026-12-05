import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface Crumb { label: string; href?: string }

/** Fil d'Ariane (le dernier élément est la page courante). */
export function Breadcrumb({ items, renderLink }: { items: Crumb[]; renderLink?: (c: Crumb, children: ReactNode) => ReactNode }) {
  return (
    <nav aria-label="Fil d’Ariane" className="text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-muted">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="flex items-center gap-1">
              {last || !c.href ? (
                <span aria-current={last ? 'page' : undefined} className={cn(last && 'font-semibold text-ink')}>{c.label}</span>
              ) : renderLink ? renderLink(c, c.label) : (
                <a href={c.href} className="hover:text-primary-700 hover:underline">{c.label}</a>
              )}
              {last ? null : <ChevronRight className="size-3.5" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Pages à afficher : 1 … 4 5 [6] 7 8 … 20 */
export function pageWindow(current: number, total: number, radius = 1): (number | 'gap')[] {
  const pages = new Set<number>([1, total]);
  for (let p = current - radius; p <= current + radius; p++) if (p >= 1 && p <= total) pages.add(p);
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1]! > 1) out.push('gap');
    out.push(p);
  });
  return out;
}

export function Pagination({ page, totalPages, onPageChange, className }: {
  page: number; totalPages: number; onPageChange: (page: number) => void; className?: string;
}) {
  if (totalPages <= 1) return null;
  const btn = 'inline-flex min-w-11 h-11 items-center justify-center rounded-[var(--radius-md)] px-2 text-sm font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-default';
  return (
    <nav aria-label="Pagination" className={cn('flex items-center justify-center gap-1', className)}>
      <button type="button" className={cn(btn, 'hover:bg-subtle')} disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Page précédente">
        <ChevronLeft className="size-5" aria-hidden />
      </button>
      {pageWindow(page, totalPages).map((p, i) =>
        p === 'gap' ? (
          <span key={`gap-${i}`} className="px-1 text-muted" aria-hidden>…</span>
        ) : (
          <button key={p} type="button" onClick={() => onPageChange(p)} aria-current={p === page ? 'page' : undefined} aria-label={`Page ${p}`}
            className={cn(btn, p === page ? 'bg-primary-700 text-white' : 'hover:bg-subtle')}>
            {p}
          </button>
        ),
      )}
      <button type="button" className={cn(btn, 'hover:bg-subtle')} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Page suivante">
        <ChevronRight className="size-5" aria-hidden />
      </button>
    </nav>
  );
}
