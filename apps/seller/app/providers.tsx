'use client';
import NextLink from 'next/link';
import type { ReactNode } from 'react';
import { LinkProvider, Toaster, TooltipProvider } from '@yianen/ui';
import { AuthProvider } from '@yianen/web';
import { StorefrontUrlProvider } from '@/lib/storefront-url';

/** Navigation Next.js pour le design system, session (jeton en mémoire), infobulles et notifications. */
export function Providers({ children, storefrontUrl }: { children: ReactNode; storefrontUrl: string }) {
  return (
    <StorefrontUrlProvider value={storefrontUrl}>
    <LinkProvider value={NextLink}>
      <TooltipProvider>
        <AuthProvider>{children}</AuthProvider>
        <Toaster />
      </TooltipProvider>
    </LinkProvider>
    </StorefrontUrlProvider>
  );
}
