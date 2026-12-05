import { Dec, DomainError, MoneyInput, dec, sum } from './money';

export interface LedgerLine { account: string; debit?: MoneyInput; credit?: MoneyInput; sellerId?: string; orderItemId?: string }
export interface NormalizedLine { account: string; debit: Dec; credit: Dec; sellerId?: string; orderItemId?: string }

/** Vérifie la partie double : chaque ligne d'un seul côté, montants ≥ 0, Σ débits = Σ crédits > 0. */
export function assertBalanced(lines: LedgerLine[]): NormalizedLine[] {
  if (lines.length < 2) throw new DomainError('LEDGER_TOO_FEW_LINES', 'Une écriture comporte au moins deux lignes');
  const norm = lines.map((l) => {
    const debit = dec(l.debit ?? 0);
    const credit = dec(l.credit ?? 0);
    if (debit.isNegative() || credit.isNegative()) throw new DomainError('LEDGER_NEGATIVE', `Montant négatif sur ${l.account}`);
    if (debit.isZero() === credit.isZero()) throw new DomainError('LEDGER_SIDE', `La ligne ${l.account} doit être au débit OU au crédit`);
    if (debit.decimalPlaces() > 2 || credit.decimalPlaces() > 2) throw new DomainError('LEDGER_PRECISION', 'Deux décimales maximum');
    return { ...l, debit, credit };
  });
  const d = sum(norm.map((l) => l.debit));
  const c = sum(norm.map((l) => l.credit));
  if (!d.equals(c)) throw new DomainError('LEDGER_UNBALANCED', `Écriture déséquilibrée : débit ${d.toFixed(2)} ≠ crédit ${c.toFixed(2)}`);
  return norm;
}

/** Écriture d'extourne : inverse débit et crédit (correction sans modifier l'original). */
export function reversalOf(lines: LedgerLine[]): NormalizedLine[] {
  return assertBalanced(assertBalanced(lines).map((l) => ({ ...l, debit: l.credit, credit: l.debit })));
}

export const ACCOUNTS = {
  pspCinetpay: '1100-PSP-CINETPAY',
  pspPaydunya: '1100-PSP-PAYDUNYA',
  cashCod: '1200-CASH-COD',
  cashHub: '1210-CASH-HUB',
  bank: '1300-BANK',
  sellerReceivable: '1400-SELLER-RECEIVABLE',
  sellerPending: '2100-SELLER-PENDING',
  sellerAvailable: '2110-SELLER-AVAILABLE',
  sellerBlocked: '2120-SELLER-BLOCKED',
  customerRefund: '2200-CUSTOMER-REFUND',
  revCommission: '4100-REV-COMMISSION',
  revDelivery: '4200-REV-DELIVERY',
  costDelivery: '6100-COST-DELIVERY',
  costPromo: '6300-COST-PROMO',
  cashDiscrepancy: '6400-COST-CASH-DISCREPANCY',
} as const;

export interface PaymentCapturedInput {
  cashAccount: string;
  amountReceived: MoneyInput;
  deliveryFee: MoneyInput;
  items: { orderItemId: string; sellerId: string; sellerNet: MoneyInput; commission: MoneyInput; platformDiscount: MoneyInput }[];
}

/**
 * Paiement confirmé (ou espèces COD rapprochées) :
 *   Débit trésorerie (montant reçu) + Débit charge promo (remises financées par YIANEN)
 *   Crédit dû vendeurs en attente (net) + Crédit commissions + Crédit livraison
 */
export function paymentCapturedEntry(i: PaymentCapturedInput): NormalizedLine[] {
  const lines: LedgerLine[] = [{ account: i.cashAccount, debit: i.amountReceived }];
  const promo = sum(i.items.map((x) => x.platformDiscount));
  if (promo.greaterThan(0)) lines.push({ account: ACCOUNTS.costPromo, debit: promo });
  for (const it of i.items) {
    if (dec(it.sellerNet).greaterThan(0)) lines.push({ account: ACCOUNTS.sellerPending, credit: it.sellerNet, sellerId: it.sellerId, orderItemId: it.orderItemId });
    if (dec(it.commission).greaterThan(0)) lines.push({ account: ACCOUNTS.revCommission, credit: it.commission, orderItemId: it.orderItemId });
  }
  if (dec(i.deliveryFee).greaterThan(0)) lines.push({ account: ACCOUNTS.revDelivery, credit: i.deliveryFee });
  return assertBalanced(lines);
}

/** Passage en disponible / blocage / déblocage d'un montant vendeur (transfert entre sous-comptes). */
export function sellerTransferEntry(from: string, to: string, amount: MoneyInput, sellerId: string, orderItemId?: string): NormalizedLine[] {
  if (from === to) throw new DomainError('LEDGER_SAME_ACCOUNT', 'Comptes source et destination identiques');
  return assertBalanced([
    { account: from, debit: amount, sellerId, ...(orderItemId ? { orderItemId } : {}) },
    { account: to, credit: amount, sellerId, ...(orderItemId ? { orderItemId } : {}) },
  ]);
}

export type WalletBucketCode = 'PENDING' | 'AVAILABLE' | 'BLOCKED' | 'DEBT';
const BUCKET_OF: Record<string, WalletBucketCode> = {
  [ACCOUNTS.sellerPending]: 'PENDING', [ACCOUNTS.sellerAvailable]: 'AVAILABLE', [ACCOUNTS.sellerBlocked]: 'BLOCKED', [ACCOUNTS.sellerReceivable]: 'DEBT',
};

/**
 * Effet d'une ligne d'écriture sur le portefeuille du vendeur (projection du grand livre) :
 * comptes de dettes envers le vendeur (passif) : crédit = +, débit = − ; créance sur le vendeur (actif) : débit = +.
 * Renvoie null pour un compte qui n'est pas un sous-compte vendeur.
 */
export function walletDelta(account: string, debit: MoneyInput, credit: MoneyInput): { bucket: WalletBucketCode; amount: Dec } | null {
  const bucket = BUCKET_OF[account];
  if (!bucket) return null;
  const d = dec(debit);
  const c = dec(credit);
  return { bucket, amount: bucket === 'DEBT' ? d.minus(c) : c.minus(d) };
}

export const PAYOUT_SOURCE_ACCOUNTS = [ACCOUNTS.bank, ACCOUNTS.pspCinetpay, ACCOUNTS.pspPaydunya] as const;

/** Reversement exécuté : le dû disponible du vendeur diminue, la trésorerie source aussi. */
export function payoutPaidEntry(amount: MoneyInput, sellerId: string, sourceAccount: string): NormalizedLine[] {
  if (!(PAYOUT_SOURCE_ACCOUNTS as readonly string[]).includes(sourceAccount)) throw new DomainError('INVALID_SOURCE_ACCOUNT', `Compte de trésorerie non autorisé : ${sourceAccount}`);
  if (!dec(amount).isInteger() || dec(amount).lte(0)) throw new DomainError('INVALID_AMOUNT', 'Montant de reversement invalide');
  return assertBalanced([{ account: ACCOUNTS.sellerAvailable, debit: amount, sellerId }, { account: sourceAccount, credit: amount }]);
}
