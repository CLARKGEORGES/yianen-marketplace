import { formatXof } from '@yianen/utils';

export const fcfa = (amount: string | number) => formatXof(String(amount));
export const productHref = (p: { slug: string; id: string }) => `/p/${p.slug}-${p.id}`;
export const optionsLabel = (o: Record<string, string> | null | undefined) => (o ? Object.values(o).join(' · ') : '');
export const dateFr = (iso: string) => new Intl.DateTimeFormat('fr-CI', { timeZone: 'Africa/Abidjan', dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso));
export const PAYMENT_LABELS: Record<string, string> = {
  CASH_ON_DELIVERY: 'Paiement à la livraison', ORANGE_MONEY: 'Orange Money', MTN_MOMO: 'MTN MoMo', WAVE: 'Wave', CARD: 'Carte bancaire',
};
export const ORDER_STATUS: Record<string, string> = {
  PENDING_PAYMENT: 'En attente de paiement', PAYMENT_FAILED: 'Paiement échoué', EXPIRED: 'Expirée', CANCELLED: 'Annulée', PAID: 'Payée',
  PROCESSING: 'En cours', PARTIALLY_DELIVERED: 'Partiellement livrée', COMPLETED: 'Livrée', PARTIALLY_REFUNDED: 'Partiellement remboursée', REFUNDED: 'Remboursée',
};
