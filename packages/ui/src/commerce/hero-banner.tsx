'use client';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { buttonVariants } from '../primitives/button';
import { UiLink } from '../lib/link';
import { cn } from '../lib/cn';

export interface BannerSlide { id: string; eyebrow?: string; title: string; subtitle?: string; ctaLabel: string; ctaHref: string; imageUrl?: string; tone?: 'primary' | 'accent' | 'dark' }

const TONES = {
  primary: 'bg-gradient-to-br from-primary-800 to-primary-600 text-white',
  accent: 'bg-gradient-to-br from-accent-700 to-accent-500 text-white',
  dark: 'bg-gradient-to-br from-ink to-ink-soft text-white',
};

/**
 * Bannière rotative accessible (motif « carousel » WAI) : défilement automatique désactivable,
 * suspendu au survol/focus et si l'utilisateur préfère réduire les animations.
 */
export function HeroBanner({ slides, intervalMs = 6000, className }: { slides: BannerSlide[]; intervalMs?: number; className?: string }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const count = slides.length;
  const go = useCallback((i: number) => setIndex(((i % count) + count) % count), [count]);

  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!playing || hovered || reduce || count < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), intervalMs);
    return () => clearInterval(t);
  }, [playing, hovered, count, intervalMs]);

  if (count === 0) return null;
  const ctrl = 'inline-flex size-10 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur hover:bg-black/40 cursor-pointer';
  return (
    <section aria-roledescription="carrousel" aria-label="Offres à la une" className={cn('relative overflow-hidden rounded-[var(--radius-xl)]', className)}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocus={() => setHovered(true)} onBlur={() => setHovered(false)}>
      <div aria-live={playing ? 'off' : 'polite'}>
        {slides.map((s, i) => (
          <div key={s.id} role="group" aria-roledescription="diapositive" aria-label={`${i + 1} sur ${count}`} hidden={i !== index}
            className={cn('relative min-h-56 sm:min-h-72 lg:min-h-80', TONES[s.tone ?? 'primary'])}>
            {s.imageUrl ? <img src={s.imageUrl} alt="" className="absolute inset-0 size-full object-cover opacity-30 mix-blend-luminosity" /> : null}
            <div className="relative flex h-full min-h-56 max-w-xl flex-col justify-center gap-3 p-6 sm:min-h-72 sm:p-10 lg:min-h-80">
              {s.eyebrow ? <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/85">{s.eyebrow}</p> : null}
              <h2 className="text-2xl font-extrabold leading-tight sm:text-4xl">{s.title}</h2>
              {s.subtitle ? <p className="text-sm text-white/90 sm:text-base">{s.subtitle}</p> : null}
              <UiLink href={s.ctaHref} className={cn(buttonVariants({ size: 'lg' }), 'mt-2 w-fit bg-white text-primary-800 hover:bg-primary-50')}>{s.ctaLabel}</UiLink>
            </div>
          </div>
        ))}
      </div>
      {count > 1 ? (
        <div className="absolute bottom-3 right-3 flex items-center gap-2">
          <button type="button" className={ctrl} onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Mettre en pause le défilement' : 'Reprendre le défilement'}>
            {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          </button>
          <button type="button" className={ctrl} onClick={() => go(index - 1)} aria-label="Offre précédente"><ChevronLeft className="size-5" aria-hidden /></button>
          <button type="button" className={ctrl} onClick={() => go(index + 1)} aria-label="Offre suivante"><ChevronRight className="size-5" aria-hidden /></button>
        </div>
      ) : null}
      {count > 1 ? (
        <div className="absolute bottom-5 left-6 flex gap-1.5 sm:left-10">
          {slides.map((s, i) => (
            <button key={s.id} type="button" onClick={() => go(i)} aria-label={`Afficher l’offre ${i + 1}`} aria-current={i === index}
              className={cn('h-2 rounded-full bg-white/50 transition-all cursor-pointer', i === index ? 'w-6 bg-white' : 'w-2')} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
