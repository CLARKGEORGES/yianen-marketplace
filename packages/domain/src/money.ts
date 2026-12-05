import Decimal from 'decimal.js';

/** Instance décimale isolée (ne modifie pas la configuration globale de decimal.js). */
export const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof D>;
export type MoneyInput = Dec | string | number;

export class DomainError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

export const dec = (v: MoneyInput): Dec => {
  const d = new D(v);
  if (!d.isFinite()) throw new DomainError('INVALID_AMOUNT', `Montant invalide : ${String(v)}`);
  return d;
};

/** Arrondi FCFA à l'unité, demi vers le haut (symétrique pour les montants négatifs). */
export const roundXof = (v: MoneyInput): Dec => dec(v).toDecimalPlaces(0, D.ROUND_HALF_UP);

/** Représentation stockée en base : DECIMAL(15,2) sous forme de chaîne "12500.00". */
export const toDb = (v: MoneyInput): string => dec(v).toFixed(2);

export const sum = (values: MoneyInput[]): Dec => values.reduce<Dec>((acc, v) => acc.plus(dec(v)), new D(0));

/**
 * Répartit `total` (entier FCFA) au prorata des poids, en unités entières.
 * Le reliquat d'arrondi est affecté aux plus grosses parts (à poids égal : la première),
 * de sorte que la somme des parts = total exactement.
 */
export function allocateProRata(total: MoneyInput, weights: MoneyInput[]): Dec[] {
  const t = dec(total);
  if (!t.isInteger() || t.isNegative()) throw new DomainError('INVALID_AMOUNT', 'Le total à répartir doit être un entier positif');
  const w = weights.map(dec);
  if (w.length === 0) throw new DomainError('EMPTY_ALLOCATION', 'Aucune ligne pour répartir le montant');
  if (w.some((x) => x.isNegative())) throw new DomainError('INVALID_WEIGHT', 'Poids négatif');
  const wSum = sum(w);
  if (wSum.isZero()) throw new DomainError('INVALID_WEIGHT', 'Somme des poids nulle');

  const shares = w.map((x) => t.times(x).dividedBy(wSum).toDecimalPlaces(0, D.ROUND_DOWN));
  let remainder = t.minus(sum(shares)).toNumber();
  const order = w.map((x, i) => ({ x, i })).sort((a, b) => b.x.comparedTo(a.x) || a.i - b.i);
  for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder--) {
    const idx = order[k]!.i;
    shares[idx] = shares[idx]!.plus(1);
  }
  return shares;
}
