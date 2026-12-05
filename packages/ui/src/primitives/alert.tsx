import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

const alertVariants = cva('flex gap-3 rounded-[var(--radius-md)] border p-4 text-sm', {
  variants: {
    tone: {
      info: 'border-info/30 bg-info-soft text-ink [&>svg]:text-info',
      success: 'border-success/30 bg-success-soft text-ink [&>svg]:text-success',
      warning: 'border-warning/40 bg-warning-soft text-ink [&>svg]:text-accent-800',
      danger: 'border-danger/30 bg-danger-soft text-ink [&>svg]:text-danger',
    },
  },
  defaultVariants: { tone: 'info' },
});
const ICONS = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle };

export function Alert({ tone = 'info', title, children, action, className }: VariantProps<typeof alertVariants> & {
  title?: string; children?: ReactNode; action?: ReactNode; className?: string;
}) {
  const Icon = ICONS[tone ?? 'info'];
  return (
    <div role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} className={cn(alertVariants({ tone }), className)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="flex flex-1 flex-col gap-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="text-ink-soft">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}
