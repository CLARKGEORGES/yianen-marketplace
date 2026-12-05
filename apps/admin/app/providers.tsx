'use client';
import NextLink from 'next/link';
import type { ReactNode } from 'react';
import { LinkProvider, Toaster, TooltipProvider } from '@yianen/ui';
import { AuthProvider } from '@yianen/web';

/** Navigation Next.js pour le design system, session (jeton en mémoire), infobulles et notifications. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <LinkProvider value={NextLink}>
      <TooltipProvider>
        <AuthProvider>{children}</AuthProvider>
        <Toaster />
      </TooltipProvider>
    </LinkProvider>
  );
}
