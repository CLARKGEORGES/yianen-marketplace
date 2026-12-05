import { MoneyInput, roundXof } from '@yianen/domain';

export const TIME_ZONE = 'Africa/Abidjan';
export const LOCALE = 'fr-CI';

/** Groupe les milliers avec une espace fine insécable (U+202F), comme l'usage français. */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** 12500 → "12 500 FCFA" (arrondi à l'unité, sans passer par les flottants). */
export function formatXof(amount: MoneyInput, options: { withCurrency?: boolean } = {}): string {
  const rounded = roundXof(amount);
  const negative = rounded.isNegative();
  const text = groupThousands(rounded.abs().toFixed(0));
  return `${negative ? '-' : ''}${text}${options.withCurrency === false ? '' : ' FCFA'}`;
}

/** Date et heure à Abidjan (UTC+0, sans heure d'été) : "25/11/2026 15:23". */
export function formatDateTimeAbidjan(date: Date): string {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${v.day}/${v.month}/${v.year} ${v.hour}:${v.minute}`;
}

export type CiOperator = 'ORANGE' | 'MTN' | 'MOOV' | 'FIXED';

/** Préfixes du plan de numérotation à 10 chiffres (depuis 2021). À tenir à jour avec l'ARTCI. */
const PREFIXES: Record<string, CiOperator> = { '07': 'ORANGE', '05': 'MTN', '01': 'MOOV', '27': 'FIXED', '25': 'FIXED', '21': 'FIXED' };

export interface CiPhone { e164: string; national: string; operator: CiOperator }

/**
 * Normalise un numéro ivoirien : accepte "07 07 12 34 56", "+225 0707123456", "002250707123456".
 * Retourne null si le numéro n'est pas valide.
 */
export function parseCiPhone(input: string): CiPhone | null {
  let digits = input.replace(/[\s.\-()]/g, '');
  if (digits.startsWith('+225')) digits = digits.slice(4);
  else if (digits.startsWith('00225')) digits = digits.slice(5);
  if (!/^\d{10}$/.test(digits)) return null;
  const operator = PREFIXES[digits.slice(0, 2)];
  if (!operator) return null;
  return { e164: `+225${digits}`, national: digits.replace(/(\d{2})(?=\d)/g, '$1 '), operator };
}
