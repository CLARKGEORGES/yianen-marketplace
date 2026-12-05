import { D, Dec, DomainError, MoneyInput, dec, roundXof } from './money';

export type CommissionRuleType = 'PRODUCT' | 'SELLER_CATEGORY' | 'CATEGORY' | 'DEFAULT';

export interface CommissionRule {
  id: string;
  ruleType: CommissionRuleType;
  productId?: string | null;
  sellerId?: string | null;
  categoryId?: string | null;
  ratePercent: MoneyInput;
  validFrom: Date;
  validTo?: Date | null;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'RETIRED';
  version: number;
}

export interface CommissionContext {
  productId: string;
  sellerId: string;
  /** Catégorie du produit puis ses ancêtres, du plus précis à la racine. */
  categoryPath: string[];
  at: Date;
}

export const isRuleActiveAt = (r: CommissionRule, at: Date): boolean =>
  r.status === 'ACTIVE' && r.validFrom.getTime() <= at.getTime() && (r.validTo == null || at.getTime() < r.validTo.getTime());

function pickOne(candidates: CommissionRule[], label: string): CommissionRule | undefined {
  if (candidates.length > 1) {
    throw new DomainError('COMMISSION_RULE_OVERLAP', `Plusieurs règles ${label} actives simultanément : ${candidates.map((c) => c.id).join(', ')}`);
  }
  return candidates[0];
}

/**
 * Résolution par priorité : PRODUIT > VENDEUR+CATÉGORIE > CATÉGORIE (remontée de l'arbre) > DÉFAUT.
 * Pour VENDEUR+CATÉGORIE et CATÉGORIE, la catégorie la plus précise l'emporte.
 * Aucune règle applicable => erreur (jamais de taux implicite).
 */
export function resolveCommissionRule(rules: CommissionRule[], ctx: CommissionContext): CommissionRule {
  const active = rules.filter((r) => isRuleActiveAt(r, ctx.at));

  const product = pickOne(active.filter((r) => r.ruleType === 'PRODUCT' && r.productId === ctx.productId), 'PRODUIT');
  if (product) return product;

  for (const categoryId of ctx.categoryPath) {
    const sc = pickOne(
      active.filter((r) => r.ruleType === 'SELLER_CATEGORY' && r.sellerId === ctx.sellerId && r.categoryId === categoryId),
      'VENDEUR+CATÉGORIE');
    if (sc) return sc;
  }
  for (const categoryId of ctx.categoryPath) {
    const c = pickOne(active.filter((r) => r.ruleType === 'CATEGORY' && r.categoryId === categoryId), 'CATÉGORIE');
    if (c) return c;
  }
  const def = pickOne(active.filter((r) => r.ruleType === 'DEFAULT'), 'DÉFAUT');
  if (def) return def;

  throw new DomainError('COMMISSION_NOT_CONFIGURED', 'Aucune règle de commission active (configurer au minimum une règle DEFAULT)');
}

export interface CommissionResult {
  baseAmount: Dec;
  ratePercent: Dec;
  commissionAmount: Dec;
  sellerNetAmount: Dec;
}

/** commission = ARRONDI(base × taux / 100) ; net = base − commission (base = commission + net exactement). */
export function computeCommission(base: MoneyInput, ratePercent: MoneyInput): CommissionResult {
  const b = dec(base);
  const r = dec(ratePercent);
  if (r.isNegative() || r.greaterThan(100)) throw new DomainError('INVALID_RATE', `Taux hors limites : ${r.toString()}`);
  if (!b.isInteger()) throw new DomainError('INVALID_AMOUNT', 'La base commissionnable doit être un montant FCFA entier');
  const commission = roundXof(b.times(r).dividedBy(100));
  return { baseAmount: b, ratePercent: r, commissionAmount: commission, sellerNetAmount: b.minus(commission) };
}

/**
 * Base commissionnable d'une ligne : marchandises après remises VENDEUR,
 * hors livraison et hors taxes collectées séparément.
 * Décision par défaut (n°4) : une remise financée par YIANEN ne réduit pas la base du vendeur.
 */
export function commissionableBase(input: {
  unitPrice: MoneyInput; quantity: number; sellerDiscount?: MoneyInput; platformDiscount?: MoneyInput; platformDiscountReducesBase?: boolean;
}): Dec {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) throw new DomainError('INVALID_QUANTITY', 'Quantité invalide');
  const gross = dec(input.unitPrice).times(input.quantity);
  let base = gross.minus(dec(input.sellerDiscount ?? 0));
  if (input.platformDiscountReducesBase) base = base.minus(dec(input.platformDiscount ?? 0));
  if (base.isNegative()) throw new DomainError('INVALID_DISCOUNT', 'Remise supérieure au montant de la ligne');
  return base;
}

/**
 * Ajustement de commission lors d'un retour de `returnedQty` unités (écriture ADJUSTMENT négative).
 * mode FULL : la commission correspondante est rendue au vendeur ; NONE : conservée par YIANEN ;
 * PERCENT : rendue à hauteur de `refundPercent` %.
 */
export function commissionReturnAdjustment(input: {
  initial: CommissionResult; quantity: number; returnedQty: number; mode: 'FULL' | 'NONE' | 'PERCENT'; refundPercent?: MoneyInput;
}): CommissionResult {
  const { initial, quantity, returnedQty, mode } = input;
  if (!Number.isInteger(returnedQty) || returnedQty <= 0 || returnedQty > quantity) {
    throw new DomainError('INVALID_QUANTITY', 'Quantité retournée invalide');
  }
  const baseBack = roundXof(initial.baseAmount.times(returnedQty).dividedBy(quantity));
  const commissionShare = roundXof(initial.commissionAmount.times(returnedQty).dividedBy(quantity));
  let commissionBack: Dec;
  if (mode === 'FULL') commissionBack = commissionShare;
  else if (mode === 'NONE') commissionBack = new D(0);
  else {
    const p = dec(input.refundPercent ?? NaN);
    if (p.isNegative() || p.greaterThan(100)) throw new DomainError('INVALID_RATE', 'Pourcentage de remboursement invalide');
    commissionBack = roundXof(commissionShare.times(p).dividedBy(100));
  }
  // Le client est remboursé de baseBack ; le vendeur supporte baseBack − commission rendue.
  return {
    baseAmount: baseBack.negated(),
    ratePercent: initial.ratePercent,
    commissionAmount: commissionBack.negated(),
    sellerNetAmount: baseBack.minus(commissionBack).negated(),
  };
}
