import { D, Dec, DomainError, MoneyInput, dec } from './money';

export type SubOrderStatus =
  | 'AWAITING_PAYMENT' | 'PENDING_SELLER' | 'ACCEPTED' | 'REJECTED_BY_SELLER' | 'PREPARING' | 'READY_FOR_PICKUP' | 'PICKED_UP' | 'AT_HUB'
  | 'QC_PASSED' | 'QC_FAILED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'DELIVERY_FAILED' | 'RETURNED_TO_SELLER' | 'CANCELLED' | 'CLOSED';

export type SubOrderAction =
  | 'CONFIRM' | 'ACCEPT' | 'REJECT' | 'START_PREPARING' | 'READY_FOR_PICKUP' | 'CANCEL'
  | 'PICK_UP' | 'RECEIVE_AT_HUB' | 'QC_PASS' | 'QC_FAIL' | 'DISPATCH' | 'BACK_TO_HUB' | 'DELIVER' | 'FAIL_DELIVERY' | 'RETURN_TO_SELLER';

/** Transitions : commande (vendeur) puis logistique (collecte → hub → contrôle qualité → livraison ou retour). */
const SUB_TRANSITIONS: Record<SubOrderAction, Partial<Record<SubOrderStatus, SubOrderStatus>>> = {
  CONFIRM: { AWAITING_PAYMENT: 'PENDING_SELLER' },
  ACCEPT: { PENDING_SELLER: 'ACCEPTED' },
  REJECT: { PENDING_SELLER: 'REJECTED_BY_SELLER' },
  START_PREPARING: { ACCEPTED: 'PREPARING' },
  READY_FOR_PICKUP: { ACCEPTED: 'READY_FOR_PICKUP', PREPARING: 'READY_FOR_PICKUP' },
  CANCEL: { AWAITING_PAYMENT: 'CANCELLED', PENDING_SELLER: 'CANCELLED', ACCEPTED: 'CANCELLED', PREPARING: 'CANCELLED', READY_FOR_PICKUP: 'CANCELLED', QC_FAILED: 'CANCELLED' },
  PICK_UP: { READY_FOR_PICKUP: 'PICKED_UP' },
  RECEIVE_AT_HUB: { PICKED_UP: 'AT_HUB' },
  QC_PASS: { AT_HUB: 'QC_PASSED' },
  QC_FAIL: { AT_HUB: 'QC_FAILED' },
  DISPATCH: { QC_PASSED: 'OUT_FOR_DELIVERY', DELIVERY_FAILED: 'OUT_FOR_DELIVERY' },
  BACK_TO_HUB: { OUT_FOR_DELIVERY: 'QC_PASSED' },
  DELIVER: { OUT_FOR_DELIVERY: 'DELIVERED' },
  FAIL_DELIVERY: { OUT_FOR_DELIVERY: 'DELIVERY_FAILED' },
  RETURN_TO_SELLER: { DELIVERY_FAILED: 'RETURNED_TO_SELLER' },
};

export function nextSubOrderStatus(from: SubOrderStatus, action: SubOrderAction, reason?: string | null): SubOrderStatus {
  const to = SUB_TRANSITIONS[action][from];
  if (!to) throw new DomainError('INVALID_TRANSITION', `Action ${action} impossible depuis le statut ${from}`);
  if ((action === 'REJECT' || action === 'CANCEL' || action === 'QC_FAIL' || action === 'FAIL_DELIVERY') && (!reason || reason.trim().length < 5)) {
    throw new DomainError('REASON_REQUIRED', 'Un motif est obligatoire');
  }
  return to;
}

const DEAD: SubOrderStatus[] = ['CANCELLED', 'REJECTED_BY_SELLER', 'RETURNED_TO_SELLER'];
const DONE: SubOrderStatus[] = ['DELIVERED', 'CLOSED'];

/** Statut d'une commande confirmée, déduit de ses sous-commandes (jamais saisi à la main). */
export function deriveOrderStatus(subs: SubOrderStatus[]): 'PROCESSING' | 'PARTIALLY_DELIVERED' | 'COMPLETED' | 'CANCELLED' {
  if (subs.length === 0) throw new DomainError('EMPTY_ORDER', 'Commande sans sous-commande');
  const alive = subs.filter((s) => !DEAD.includes(s));
  if (alive.length === 0) return 'CANCELLED';
  const done = alive.filter((s) => DONE.includes(s)).length;
  if (done === alive.length) return 'COMPLETED';
  return done > 0 ? 'PARTIALLY_DELIVERED' : 'PROCESSING';
}

export interface CouponRule {
  type: 'PERCENT' | 'FIXED';
  value: MoneyInput;
  minOrderAmount?: MoneyInput | null;
  maxDiscount?: MoneyInput | null;
}

/**
 * Remise d'un coupon sur le montant des marchandises (hors livraison), en FCFA entiers, arrondie à l'unité inférieure
 * (jamais plus que promis), plafonnée par `maxDiscount` et par le montant lui-même.
 */
export function couponDiscount(rule: CouponRule, merchandiseTotal: MoneyInput): Dec {
  const total = dec(merchandiseTotal);
  if (rule.minOrderAmount != null && total.lt(dec(rule.minOrderAmount))) {
    throw new DomainError('COUPON_MIN_NOT_REACHED', `Montant minimum de commande : ${dec(rule.minOrderAmount).toFixed(0)} FCFA`);
  }
  const v = dec(rule.value);
  if (v.lte(0) || (rule.type === 'PERCENT' && v.gt(100))) throw new DomainError('COUPON_INVALID', 'Coupon mal configuré');
  let d = rule.type === 'PERCENT' ? total.times(v).dividedBy(100).toDecimalPlaces(0, D.ROUND_DOWN) : v.toDecimalPlaces(0, D.ROUND_DOWN);
  if (rule.maxDiscount != null) d = D.min(d, dec(rule.maxDiscount));
  return D.min(d, total);
}

/** Total payé par le client = marchandises − remises + livraison (contrôle d'intégrité aussi imposé par un CHECK SQL). */
export function orderTotal(merchandise: MoneyInput, discount: MoneyInput, delivery: MoneyInput): Dec {
  const m = dec(merchandise);
  const d = dec(discount);
  if (d.isNegative() || d.gt(m)) throw new DomainError('INVALID_DISCOUNT', 'Remise incohérente');
  return m.minus(d).plus(dec(delivery));
}
