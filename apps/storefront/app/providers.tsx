'use client';
import NextLink from 'next/link';
import type { ReactNode } from 'react';
import { LinkProvider, Toaster, TooltipProvider } from '@yianen/ui';
import { AuthProvider } from '@/lib/auth';
import { CartProvider } from '@/lib/cart';

/** Navigation Next.js pour le design system, session client, panier, infobulles et notifications. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <LinkProvider value={NextLink}>
      <TooltipProvider>
        <AuthProvider>
          <CartProvider>
            {children}
            <Toaster />
          </CartProvider>
        </AuthProvider>
      </TooltipProvider>
    </LinkProvider>
  );
}
