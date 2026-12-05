import { formatXof } from '@yianen/utils';

export const fcfa = (amount: string | number | null | undefined) => (amount === null || amount === undefined || amount === '' ? '—' : formatXof(String(amount)));
const tz = { timeZone: 'Africa/Abidjan' } as const;
export const dateFr = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('fr-CI', { ...tz, dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso)) : '—');
export const dateShort = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('fr-CI', { ...tz, dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : '—');
export const dayFr = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('fr-CI', { ...tz, dateStyle: 'medium' }).format(new Date(iso)) : '—');
/** Date du jour à Abidjan (AAAA-MM-JJ). */
export const todayAbidjan = () => new Intl.DateTimeFormat('en-CA', { ...tz }).format(new Date());
export const optionsLabel = (o: Record<string, string> | null | undefined) => (o ? Object.values(o).join(' · ') : '');
