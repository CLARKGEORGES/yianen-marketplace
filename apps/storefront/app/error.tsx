'use client';
import { ErrorState } from '@yianen/ui';

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState title="Cette page n’a pas pu s’afficher" description="Le service est momentanément indisponible. Réessayez dans quelques instants." onRetry={reset} />;
}
