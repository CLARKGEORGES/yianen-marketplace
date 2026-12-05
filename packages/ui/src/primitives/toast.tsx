'use client';
import { Toaster as Sonner, toast } from 'sonner';

/** Notifications éphémères (succès, erreur, information). Placer <Toaster /> une fois dans la mise en page. */
export function Toaster() {
  return (
    <Sonner
      position="top-center"
      closeButton
      // Couleurs du design system (texte encre sur fond doux : contraste AA, contrairement aux « richColors » de Sonner)
      toastOptions={{
        className: 'font-sans',
        duration: 5000,
        classNames: {
          toast: '!border !border-line !bg-surface !text-ink',
          success: '!border-success/40 !bg-success-soft !text-ink',
          error: '!border-danger/40 !bg-danger-soft !text-ink',
          warning: '!border-warning/40 !bg-warning-soft !text-ink',
          info: '!border-info/30 !bg-info-soft !text-ink',
          description: '!text-ink-soft',
        },
      }}
      containerAriaLabel="Notifications"
    />
  );
}
export { toast };
