'use client';
import { Loader2, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';

export type SuggestionKind = 'product' | 'brand' | 'store' | 'category';
export interface SearchSuggestion { id: string; label: string; kind: SuggestionKind; href: string }

const KIND_LABEL: Record<SuggestionKind, string> = { product: 'Produits', brand: 'Marques', store: 'Boutiques', category: 'Catégories' };

/**
 * Barre de recherche avec suggestions (motif « combobox » WAI-ARIA) :
 * ↑/↓ pour naviguer, Entrée pour choisir, Échap pour fermer. Requêtes anti-rebond, réponses périmées ignorées.
 */
export function SearchBar({ fetchSuggestions, onSearch, onSelect, defaultValue = '', debounceMs = 200, placeholder = 'Rechercher un produit, une marque, une boutique…', className }: {
  fetchSuggestions: (query: string, signal: AbortSignal) => Promise<SearchSuggestion[]>;
  onSearch: (query: string) => void;
  onSelect: (s: SearchSuggestion) => void;
  defaultValue?: string; debounceMs?: number; placeholder?: string; className?: string;
}) {
  const [query, setQuery] = useState(defaultValue);
  const [items, setItems] = useState<SearchSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setItems([]); setLoading(false); return; }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      fetchSuggestions(q, ctrl.signal)
        .then((r) => { if (!ctrl.signal.aborted) { setItems(r); setActive(-1); } })
        .catch(() => { if (!ctrl.signal.aborted) setItems([]); })
        .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    }, debounceMs);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [query, debounceMs, fetchSuggestions]);

  const expanded = open && items.length > 0;
  const choose = (s: SearchSuggestion) => { setOpen(false); setQuery(s.label); onSelect(s); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (expanded && active >= 0) return choose(items[active]!);
    const q = query.trim();
    if (q) { setOpen(false); onSearch(q); }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => (items.length ? (a + 1) % items.length : -1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (items.length ? (a - 1 + items.length) % items.length : -1)); }
    else if (e.key === 'Escape') { setOpen(false); setActive(-1); }
  };

  let lastKind: SuggestionKind | null = null;
  return (
    <form role="search" onSubmit={submit} className={cn('relative w-full', className)}>
      <div className="flex h-11 items-center overflow-hidden rounded-[var(--radius-md)] border border-line-strong bg-surface focus-within:border-primary-600 focus-within:ring-2 focus-within:ring-primary-200">
        <Search className="ml-3 size-5 shrink-0 text-muted" aria-hidden />
        <input
          ref={inputRef} type="search" role="combobox" aria-label="Rechercher" aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId}
          aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
          value={query} placeholder={placeholder} autoComplete="off" enterKeyHint="search"
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {loading ? <Loader2 className="mr-1 size-4 animate-spin text-muted" aria-label="Recherche en cours" /> : null}
        {query ? (
          <button type="button" onClick={() => { setQuery(''); setItems([]); inputRef.current?.focus(); }} aria-label="Effacer la recherche" className="inline-flex size-9 items-center justify-center text-muted hover:text-ink cursor-pointer">
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
        <button type="submit" className="h-full bg-primary-700 px-4 text-sm font-semibold text-white hover:bg-primary-800 cursor-pointer">
          <span className="hidden sm:inline">Rechercher</span><Search className="size-5 sm:hidden" aria-label="Rechercher" />
        </button>
      </div>
      <ul id={listId} role="listbox" aria-label="Suggestions" hidden={!expanded}
        className="absolute inset-x-0 top-full z-40 mt-1 max-h-96 overflow-y-auto rounded-[var(--radius-md)] border border-line bg-surface py-1 shadow-[var(--shadow-raised)]">
        {items.map((s, i) => {
          const header = s.kind !== lastKind ? KIND_LABEL[s.kind] : null;
          lastKind = s.kind;
          return (
            <li key={`${s.kind}-${s.id}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); choose(s); }} onMouseEnter={() => setActive(i)}
              className={cn('cursor-pointer px-3 py-2 text-sm', i === active && 'bg-primary-50')}>
              {header ? <span aria-hidden className="mb-1 block text-[0.68rem] font-bold uppercase tracking-wide text-muted">{header}</span> : null}
              <span className="text-ink">{s.label}</span><span className="sr-only"> — {KIND_LABEL[s.kind]}</span>
            </li>
          );
        })}
      </ul>
    </form>
  );
}
