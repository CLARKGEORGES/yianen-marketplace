import type { Metadata } from 'next';
import { Alert, Card } from '@yianen/ui';
import { dateFr } from '@/lib/format';
import { apiUrl } from '@/lib/server-api';
import type { PublicTracking } from '@/lib/types';
import { TrackingForm } from '../tracking-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Suivi de colis', robots: { index: false, follow: false } };
const STATUS: Record<string, string> = {
  PACKED: 'Préparé au hub', ASSIGNED: 'Confié à un livreur', OUT_FOR_DELIVERY: 'En cours de livraison', DELIVERED: 'Livré',
  FAILED_ATTEMPT: 'Tentative infructueuse', RETURNING: 'Retour en cours', RETURNED: 'Retourné', CANCELLED: 'Annulé',
};

async function load(n: string): Promise<PublicTracking | null | 'error'> {
  if (!/^YN[0-9A-Z*~$=]{11}$/.test(n)) return null;
  try {
    const r = await fetch(`${apiUrl()}/v1/tracking/${encodeURIComponent(n)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (r.status === 404 || r.status === 422) return null;
    return r.ok ? ((await r.json()) as PublicTracking) : 'error';
  } catch { return 'error'; }
}

export default async function Page({ params }: { params: Promise<{ numero: string }> }) {
  const n = decodeURIComponent((await params).numero).toUpperCase();
  const t = await load(n);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-bold text-primary-900">Suivi du colis <span className="font-mono">{n}</span></h1>
      {t === 'error' ? <Alert tone="danger">Suivi momentanément indisponible, réessayez dans quelques instants.</Alert>
        : !t ? <><Alert tone="warning" title="Numéro inconnu">Vérifiez le numéro saisi.</Alert><TrackingForm defaultValue={n} /></>
        : (
          <Card className="p-5">
            <p className="mb-3 text-lg font-semibold" data-testid="tracking-status">{STATUS[t.status] ?? t.status}{t.destination ? ` · ${t.destination}` : ''}</p>
            <ol className="flex flex-col gap-2 border-l-2 border-primary-200 pl-4">
              {[...t.events].reverse().map((e, i) => <li key={i}><p className="font-medium">{e.label}</p><p className="text-xs text-muted">{dateFr(e.at)}</p></li>)}
            </ol>
          </Card>
        )}
    </div>
  );
}
