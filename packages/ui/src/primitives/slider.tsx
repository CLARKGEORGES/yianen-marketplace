'use client';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '../lib/cn';

/** Curseur (simple ou double). `thumbLabels` : nom accessible de chaque poignée. */
export const Slider = forwardRef<ElementRef<typeof SliderPrimitive.Root>, ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & { thumbLabels: string[] }>(
  ({ className, thumbLabels, ...props }, ref) => (
    <SliderPrimitive.Root ref={ref} className={cn('relative flex h-6 w-full touch-none select-none items-center', className)} {...props}>
      <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-line">
        <SliderPrimitive.Range className="absolute h-full bg-primary-700" />
      </SliderPrimitive.Track>
      {thumbLabels.map((label) => (
        <SliderPrimitive.Thumb key={label} aria-label={label} className="block size-6 rounded-full border-2 border-primary-700 bg-surface shadow-[var(--shadow-card)]" />
      ))}
    </SliderPrimitive.Root>
  ),
);
Slider.displayName = 'Slider';
