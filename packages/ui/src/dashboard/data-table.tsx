'use client';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState, ErrorState } from '../feedback/states';
import { Pagination } from '../primitives/navigation';
import { Skeleton } from '../primitives/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/table';
import { cn } from '../lib/cn';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  className?: string;
}
export interface SortState { key: string; direction: 'asc' | 'desc' }

/**
 * Tableau de données piloté par le serveur (tri et pagination contrôlés : jamais tout le catalogue dans le navigateur).
 * Gère chargement, erreur avec relance, et résultat vide.
 */
export function DataTable<T>({ caption, columns, rows, rowKey, status = 'success', sort, onSortChange, page, totalPages, onPageChange, onRetry, emptyTitle = 'Aucun élément', emptyAction }: {
  caption: string; columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string;
  status?: 'loading' | 'error' | 'success'; sort?: SortState; onSortChange?: (s: SortState) => void;
  page?: number; totalPages?: number; onPageChange?: (p: number) => void; onRetry?: () => void; emptyTitle?: string; emptyAction?: ReactNode;
}) {
  if (status === 'error') return <ErrorState title="Impossible de charger les données" onRetry={onRetry} />;
  const align = (a?: string) => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left');
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-[var(--radius-lg)] border border-line bg-surface">
        <Table aria-busy={status === 'loading' || undefined}>
          <caption className="sr-only">{caption}</caption>
          <TableHeader>
            <tr>
              {columns.map((c) => {
                const active = sort?.key === c.key;
                const ariaSort = active ? (sort!.direction === 'asc' ? 'ascending' : 'descending') : c.sortable ? 'none' : undefined;
                return (
                  <TableHead key={c.key} aria-sort={ariaSort} className={cn(align(c.align), c.className)}>
                    {c.sortable && onSortChange ? (
                      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-ink cursor-pointer"
                        onClick={() => onSortChange({ key: c.key, direction: active && sort!.direction === 'asc' ? 'desc' : 'asc' })}>
                        {c.header}
                        {active ? (sort!.direction === 'asc' ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />) : <ArrowUpDown className="size-3.5 opacity-50" aria-hidden />}
                      </button>
                    ) : c.header}
                  </TableHead>
                );
              })}
            </tr>
          </TableHeader>
          <TableBody>
            {status === 'loading'
              ? Array.from({ length: 5 }, (_, i) => (
                  <TableRow key={i}>{columns.map((c) => <TableCell key={c.key}><Skeleton className="h-4 w-full max-w-40" /></TableCell>)}</TableRow>
                ))
              : rows.map((r) => (
                  <TableRow key={rowKey(r)}>{columns.map((c) => <TableCell key={c.key} className={cn(align(c.align), c.className)}>{c.cell(r)}</TableCell>)}</TableRow>
                ))}
          </TableBody>
        </Table>
        {status === 'success' && rows.length === 0 ? <EmptyState className="m-4" title={emptyTitle} action={emptyAction} /> : null}
      </div>
      {page && totalPages && onPageChange ? <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} /> : null}
    </div>
  );
}
