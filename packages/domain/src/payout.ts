import { D, Dec, DomainError, MoneyInput, dec, sum } from './money';

/** eligible_at = delivery_confirmed_at + délai (heures, paramètre payout.delay_hours). */
export function computeEligibleAt(deliveryConfirmedAt: Date, delayHours: number | null | undefined): Date {
  if (delayHours == null) throw new DomainError('SETTING_MISSING', 'Paramètre payout.delay_hours non renseigné');
  if (!Number.isInteger(delayHours) || delayHours < 0) throw new DomainError('INVALID_SETTING', 'Délai de reversement invalide');
  return new Date(deliveryConfirmedAt.getTime() + delayHours * 3_600_000);
}

export interface EligibilityInput {
  /** Net vendeur de la ligne (somme des écritures INITIAL + ADJUSTMENT). */
  sellerNet: MoneyInput;
  deliveryConfirmedAt: Date | null;
  delayHours: number | null | undefined;
  now: Date;
  /** Paiement confirmé par le PSP (Mobile Money / carte) ou espèces COD remises et rapprochées. */
  paymentReconciled: boolean;
  /** Montants des blocages ACTIFS sur cette ligne. */
  activeHolds: MoneyInput[];
  sellerPayoutsFrozen: boolean;
}

export type EligibilityStatus = 'WAITING' | 'ELIGIBLE' | 'BLOCKED';
export interface EligibilityResult {
  status: EligibilityStatus;
  eligibleAt: Date | null;
  eligibleAmount: Dec;
  blockedAmount: Dec;
  pendingAmount: Dec;
  reasons: string[];
}

/**
 * Règle des 48 h : les fonds deviennent disponibles quand le délai est écoulé ET le paiement rapproché,
 * déduction faite des blocages actifs (limités au montant de la ligne). Le reste reste libérable.
 */
export function computeEligibility(i: EligibilityInput): EligibilityResult {
  const net = dec(i.sellerNet);
  if (net.isNegative()) throw new DomainError('NEGATIVE_NET', 'Net vendeur négatif : traiter comme dette vendeur');
  const holds = sum(i.activeHolds);
  if (holds.isNegative()) throw new DomainError('INVALID_HOLD', 'Montant de blocage négatif');
  const blocked = D.min(holds, net);
  const free = net.minus(blocked);
  const reasons: string[] = [];

  if (!i.deliveryConfirmedAt) {
    return { status: 'WAITING', eligibleAt: null, eligibleAmount: new D(0), blockedAmount: blocked, pendingAmount: free, reasons: ['NOT_DELIVERED'] };
  }
  const eligibleAt = computeEligibleAt(i.deliveryConfirmedAt, i.delayHours);
  if (i.now.getTime() < eligibleAt.getTime()) reasons.push('DELAY_NOT_ELAPSED');
  if (!i.paymentReconciled) reasons.push('PAYMENT_NOT_RECONCILED');
  if (i.sellerPayoutsFrozen) reasons.push('SELLER_FROZEN');

  if (reasons.length > 0) {
    return { status: 'WAITING', eligibleAt, eligibleAmount: new D(0), blockedAmount: blocked, pendingAmount: free, reasons };
  }
  if (free.isZero() && blocked.greaterThan(0)) {
    return { status: 'BLOCKED', eligibleAt, eligibleAmount: new D(0), blockedAmount: blocked, pendingAmount: new D(0), reasons: ['HOLD'] };
  }
  return { status: 'ELIGIBLE', eligibleAt, eligibleAmount: free, blockedAmount: blocked, pendingAmount: new D(0), reasons: blocked.greaterThan(0) ? ['PARTIAL_HOLD'] : [] };
}

/** Contrôle d'une demande de reversement. */
export function validatePayoutRequest(input: { amount: MoneyInput; available: MoneyInput; sellerDebt: MoneyInput; minAmount: MoneyInput | null | undefined }): Dec {
  if (input.minAmount == null) throw new DomainError('SETTING_MISSING', 'Paramètre payout.min_amount non renseigné');
  const amount = dec(input.amount);
  if (!amount.isInteger() || amount.lte(0)) throw new DomainError('INVALID_AMOUNT', 'Montant de reversement invalide');
  if (amount.lt(dec(input.minAmount))) throw new DomainError('PAYOUT_BELOW_MINIMUM', 'Montant inférieur au minimum');
  const payable = dec(input.available).minus(dec(input.sellerDebt));
  if (amount.gt(payable)) throw new DomainError('INSUFFICIENT_AVAILABLE', 'Montant supérieur au solde disponible (dette déduite)');
  return amount;
}

/** Séparation des tâches : la personne qui approuve ne peut pas être celle qui a préparé. */
export function assertMakerChecker(preparedBy: string, approvedBy: string): void {
  if (preparedBy === approvedBy) throw new DomainError('MAKER_CHECKER', 'Le reversement doit être approuvé par une autre personne que le préparateur');
}
