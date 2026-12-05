import type { Metadata } from 'next';
import { Card, Logo, StatusBadge } from '@yianen/ui';
import { formatDateTimeAbidjan } from '@yianen/utils';
import { fetchReadiness } from '@/lib/api';

// Page technique : vérifie la chaîne application → API → MySQL / Redis / Meilisearch (supervision, tests de fumée).
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: { absolute: 'YIANEN Administration' } };

const LABELS = { mysql: 'Base de données', redis: 'Files et cache', meilisearch: 'Moteur de recherche' } as const;

export default async function Page() {
  const report = await fetchReadiness();
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 p-6">
      <header className="flex flex-col gap-3">
        <Logo />
        <p className="text-sm font-semibold uppercase tracking-wide text-accent-700">Back-office</p>
        <h1 className="text-3xl font-bold text-primary-900">YIANEN Administration</h1>
      </header>
      <Card className="p-5">
        <h2 className="mb-4 text-lg font-semibold">État de la plateforme</h2>
        <ul className="flex flex-col gap-3">
          <li>
            <StatusBadge status={report ? 'up' : 'down'} label="API" />
          </li>
          {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((k) => (
            <li key={k}>
              <StatusBadge status={report ? report.checks[k].status : 'unknown'} label={LABELS[k]} />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">Vérifié le {formatDateTimeAbidjan(new Date())} (heure d’Abidjan)</p>
      </Card>
    </main>
  );
}
