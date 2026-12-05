'use client';
import { formatXof } from '@yianen/utils';
import { SlidersHorizontal } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '../primitives/button';
import { Checkbox, RadioGroup, RadioGroupItem } from '../primitives/checkbox';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../primitives/dialog';
import { Select } from '../primitives/input';
import { Label } from '../primitives/label';
import { Slider } from '../primitives/slider';
import { Rating } from './price';

export interface ProductFilters { priceMin: number; priceMax: number; minRating: number | null; inStockOnly: boolean; brands: string[] }
export interface FilterOptions { priceFloor: number; priceCeiling: number; priceStep?: number; brands: { slug: string; name: string; count: number }[] }

export const emptyFilters = (o: FilterOptions): ProductFilters => ({ priceMin: o.priceFloor, priceMax: o.priceCeiling, minRating: null, inStockOnly: false, brands: [] });

export function countActiveFilters(f: ProductFilters, o: FilterOptions): number {
  return (f.priceMin > o.priceFloor || f.priceMax < o.priceCeiling ? 1 : 0) + (f.minRating ? 1 : 0) + (f.inStockOnly ? 1 : 0) + f.brands.length;
}

/** Panneau de filtres (prix, note, disponibilité, marques). Les filtres ne s'appliquent qu'au clic sur « Appliquer ». */
export function FilterPanel({ value, options, onApply }: { value: ProductFilters; options: FilterOptions; onApply: (f: ProductFilters) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const id = useId();
  const step = options.priceStep ?? 500;

  return (
    <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); onApply(draft); }}>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-bold">Prix</legend>
        <Slider min={options.priceFloor} max={options.priceCeiling} step={step} value={[draft.priceMin, draft.priceMax]} minStepsBetweenThumbs={1}
          thumbLabels={['Prix minimum', 'Prix maximum']} onValueChange={([a, b]) => setDraft({ ...draft, priceMin: a!, priceMax: b! })} />
        <p className="text-sm text-ink-soft" aria-live="polite">{formatXof(draft.priceMin)} – {formatXof(draft.priceMax)}</p>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-bold">Note minimale</legend>
        <RadioGroup value={draft.minRating ? String(draft.minRating) : 'all'} onValueChange={(v) => setDraft({ ...draft, minRating: v === 'all' ? null : Number(v) })}>
          {['all', '4', '3', '2'].map((v) => (
            <div key={v} className="flex items-center gap-3">
              <RadioGroupItem value={v} id={`${id}-r${v}`} />
              <Label htmlFor={`${id}-r${v}`} className="flex items-center gap-2 font-normal">
                {v === 'all' ? 'Toutes les notes' : <><Rating value={Number(v)} /><span>et plus</span></>}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      <div className="flex items-center gap-3">
        <Checkbox id={`${id}-stock`} checked={draft.inStockOnly} onCheckedChange={(c) => setDraft({ ...draft, inStockOnly: c === true })} />
        <Label htmlFor={`${id}-stock`} className="font-normal">Disponible uniquement</Label>
      </div>
      {options.brands.length ? (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">Marques</legend>
          <div className="flex max-h-56 flex-col gap-3 overflow-y-auto">
            {options.brands.map((b) => {
              const checked = draft.brands.includes(b.slug);
              return (
                <div key={b.slug} className="flex items-center gap-3">
                  <Checkbox id={`${id}-b-${b.slug}`} checked={checked}
                    onCheckedChange={(c) => setDraft({ ...draft, brands: c === true ? [...draft.brands, b.slug] : draft.brands.filter((x) => x !== b.slug) })} />
                  <Label htmlFor={`${id}-b-${b.slug}`} className="flex-1 font-normal">{b.name}</Label>
                  <span className="text-xs text-muted">{b.count}</span>
                </div>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" onClick={() => { const e = emptyFilters(options); setDraft(e); onApply(e); }}>Réinitialiser</Button>
        <Button type="submit" className="flex-1">Appliquer</Button>
      </div>
    </form>
  );
}

/** Sur mobile, le panneau de filtres s'ouvre dans un tiroir depuis le bas. */
export function FilterSheet(props: { value: ProductFilters; options: FilterOptions; onApply: (f: ProductFilters) => void; resultCount: number }) {
  const [open, setOpen] = useState(false);
  const active = countActiveFilters(props.value, props.options);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <SlidersHorizontal aria-hidden />Filtres{active ? <span className="rounded-full bg-primary-700 px-1.5 text-xs text-white">{active}</span> : null}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="bottom" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Filtrer {props.resultCount} résultats</DialogTitle></DialogHeader>
          <DialogBody className="pb-6"><FilterPanel {...props} onApply={(f) => { props.onApply(f); setOpen(false); }} /></DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

export type SortKey = 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'rating' | 'best_sellers';
const SORTS: Record<SortKey, string> = {
  relevance: 'Pertinence', best_sellers: 'Meilleures ventes', newest: 'Nouveautés', price_asc: 'Prix croissant', price_desc: 'Prix décroissant', rating: 'Mieux notés',
};
export function SortSelect({ value, onChange }: { value: SortKey; onChange: (v: SortKey) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="whitespace-nowrap font-normal text-muted">Trier par</Label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value as SortKey)} className="w-auto">
        {(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>{SORTS[k]}</option>)}
      </Select>
    </div>
  );
}
