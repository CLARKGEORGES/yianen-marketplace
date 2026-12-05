'use client';
import { Minus, Plus } from 'lucide-react';
import { cn } from '../lib/cn';

/** Sélecteur de quantité borné (min ≤ valeur ≤ max = stock disponible). */
export function QuantityStepper({ value, onChange, min = 1, max, label = 'Quantité', disabled, className }: {
  value: number; onChange: (v: number) => void; min?: number; max: number; label?: string; disabled?: boolean; className?: string;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Number.isFinite(v) ? Math.trunc(v) : min)));
  const btn = 'inline-flex size-10 items-center justify-center text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer disabled:cursor-default';
  return (
    <div role="group" aria-label={label} className={cn('inline-flex items-center overflow-hidden rounded-[var(--radius-md)] border border-line-strong bg-surface', className)}>
      <button type="button" className={btn} onClick={() => set(value - 1)} disabled={disabled || value <= min} aria-label="Diminuer la quantité"><Minus className="size-4" aria-hidden /></button>
      <input
        type="number" inputMode="numeric" aria-label={label} min={min} max={max} value={value} disabled={disabled}
        onChange={(e) => set(Number(e.target.value))}
        className="h-10 w-12 border-x border-line text-center text-base font-semibold [appearance:textfield] focus-visible:outline-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" className={btn} onClick={() => set(value + 1)} disabled={disabled || value >= max} aria-label="Augmenter la quantité"><Plus className="size-4" aria-hidden /></button>
    </div>
  );
}
