import { cn } from '../lib/cn';

/**
 * Logo YIANEN : trois chemins (vendeurs) qui convergent vers un point commun (le client),
 * formant un « Y ». Point orange = la livraison qui arrive.
 */
export function LogoMark({ className, decorative = false }: { className?: string; decorative?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('size-9 shrink-0', className)} {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': 'YIANEN' })}>
      <rect width="40" height="40" rx="11" fill="var(--color-primary-700)" />
      <path d="M11 10.5 L20 20.5 L29 10.5" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 20.5 V30" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      <circle cx="29.5" cy="29.5" r="3.6" fill="var(--color-accent-500)" />
    </svg>
  );
}

export function Logo({ className, variant = 'default' }: { className?: string; variant?: 'default' | 'inverse' }) {
  return (
    <span role="img" aria-label="YIANEN Marketplace" className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark decorative />
      <span aria-hidden className="flex flex-col leading-none">
        <span className={cn('text-xl font-extrabold tracking-[0.14em]', variant === 'inverse' ? 'text-white' : 'text-primary-800')}>YIANEN</span>
        <span className={cn('text-[0.6rem] font-semibold uppercase tracking-[0.32em]', variant === 'inverse' ? 'text-primary-100' : 'text-accent-700')}>Marketplace</span>
      </span>
    </span>
  );
}
