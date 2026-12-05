import { D, Dec, DomainError, MoneyInput, dec, roundXof, sum } from './money';

export interface Dimensions { lengthCm: MoneyInput; widthCm: MoneyInput; heightCm: MoneyInput }

/** poids_volumétrique = L × l × H / coefficient (kg, 3 décimales). */
export function volumetricWeightKg(dim: Dimensions, divisor: number | null | undefined): Dec {
  if (divisor == null) throw new DomainError('SETTING_MISSING', 'Paramètre logistics.volumetric_divisor non renseigné');
  if (!Number.isInteger(divisor) || divisor <= 0) throw new DomainError('INVALID_SETTING', 'Coefficient volumétrique invalide');
  const [l, w, h] = [dec(dim.lengthCm), dec(dim.widthCm), dec(dim.heightCm)];
  if (l.lte(0) || w.lte(0) || h.lte(0)) throw new DomainError('INVALID_DIMENSIONS', 'Dimensions obligatoires et positives');
  return l.times(w).times(h).dividedBy(divisor).toDecimalPlaces(3, D.ROUND_HALF_UP);
}

/** poids_facturable = MAX(réel, volumétrique), arrondi à la tranche supérieure (step) si fourni. */
export function billableWeightKg(realKg: MoneyInput, volumetricKg: MoneyInput, roundingStepKg?: MoneyInput | null): Dec {
  const real = dec(realKg);
  if (real.lte(0)) throw new DomainError('INVALID_WEIGHT', 'Poids réel obligatoire et positif');
  const max = D.max(real, dec(volumetricKg));
  if (roundingStepKg == null) return max;
  const step = dec(roundingStepKg);
  if (step.lte(0)) throw new DomainError('INVALID_SETTING', 'Pas d’arrondi du poids invalide');
  return max.dividedBy(step).toDecimalPlaces(0, D.ROUND_UP).times(step);
}

export interface WeightRange { minKg: MoneyInput; maxKg?: MoneyInput | null; basePrice: MoneyInput; pricePerExtraKg?: MoneyInput }

/**
 * Prix selon la grille : tranche telle que min ≤ poids < max (max NULL = sans plafond).
 * Dans la tranche ouverte, chaque kg entamé au-delà de minKg est facturé pricePerExtraKg.
 */
export function priceForWeight(ranges: WeightRange[], weightKg: MoneyInput): Dec {
  const w = dec(weightKg);
  const sorted = [...ranges].sort((a, b) => dec(a.minKg).comparedTo(dec(b.minKg)));
  const r = sorted.find((x) => w.gte(dec(x.minKg)) && (x.maxKg == null || w.lt(dec(x.maxKg))));
  if (!r) throw new DomainError('NO_RATE_FOR_WEIGHT', `Aucune tranche tarifaire pour ${w.toString()} kg`);
  const extraKg = w.minus(dec(r.minKg)).toDecimalPlaces(0, D.ROUND_UP);
  const extra = r.maxKg == null ? extraKg.times(dec(r.pricePerExtraKg ?? 0)) : new D(0);
  return roundXof(dec(r.basePrice).plus(extra));
}

export type SurchargeCalc = 'FIXED' | 'PERCENT' | 'PER_KG' | 'PER_PARCEL';
export interface Surcharge {
  code: string;
  label: string;
  lineType: 'PICKUP' | 'PREPARATION' | 'TRANSPORT' | 'SURCHARGE';
  calcType: SurchargeCalc;
  value: MoneyInput;
  /** Conditions : perSeller (×nb vendeurs), fragile, oversize. */
  appliesWhen?: { perSeller?: boolean; fragile?: boolean; oversize?: boolean } | null;
}

export interface QuoteItem {
  sellerId: string;
  quantity: number;
  weightKg: MoneyInput;
  dims: Dimensions;
  fragile?: boolean;
  oversize?: boolean;
}

export interface QuoteInput {
  items: QuoteItem[];
  weightRanges: WeightRange[];
  surcharges: Surcharge[];
  volumetricDivisor: number | null | undefined;
  weightRoundingStepKg?: MoneyInput | null;
  consolidationEnabled: boolean;
}

export interface QuoteLine { lineType: 'BASE' | Surcharge['lineType']; code: string; label: string; amount: Dec }
export interface Parcel { sellerIds: string[]; billableKg: Dec; fragile: boolean; oversize: boolean }
export interface QuoteResult { parcels: Parcel[]; totalBillableKg: Dec; sellersCount: number; lines: QuoteLine[]; total: Dec }

/**
 * Planifie les colis finaux :
 *  - articles fragiles ou hors gabarit : un colis dédié par vendeur et par nature ;
 *  - autres articles : un seul colis consolidé au hub si la consolidation est active, sinon un colis par vendeur.
 */
export function planParcels(input: Pick<QuoteInput, 'items' | 'volumetricDivisor' | 'weightRoundingStepKg' | 'consolidationEnabled'>): Parcel[] {
  if (input.items.length === 0) throw new DomainError('EMPTY_CART', 'Aucun article à livrer');
  const groups = new Map<string, { sellerIds: Set<string>; real: Dec; vol: Dec; fragile: boolean; oversize: boolean }>();
  for (const it of input.items) {
    if (!Number.isInteger(it.quantity) || it.quantity <= 0) throw new DomainError('INVALID_QUANTITY', 'Quantité invalide');
    const special = Boolean(it.fragile || it.oversize);
    const key = special ? `${it.sellerId}|${it.fragile ? 'F' : ''}${it.oversize ? 'O' : ''}` : input.consolidationEnabled ? 'CONSOLIDATED' : it.sellerId;
    const g = groups.get(key) ?? { sellerIds: new Set<string>(), real: new D(0), vol: new D(0), fragile: Boolean(it.fragile), oversize: Boolean(it.oversize) };
    g.sellerIds.add(it.sellerId);
    g.real = g.real.plus(dec(it.weightKg).times(it.quantity));
    g.vol = g.vol.plus(volumetricWeightKg(it.dims, input.volumetricDivisor).times(it.quantity));
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    sellerIds: [...g.sellerIds].sort(),
    billableKg: billableWeightKg(g.real, g.vol, input.weightRoundingStepKg),
    fragile: g.fragile,
    oversize: g.oversize,
  }));
}

/** Devis client : transport par colis (grille) + suppléments paramétrés. Aucun tarif en dur. */
export function computeDeliveryQuote(input: QuoteInput): QuoteResult {
  if (input.weightRanges.length === 0) throw new DomainError('RATE_CARD_MISSING', 'Aucune grille tarifaire active pour cette zone');
  const parcels = planParcels(input);
  const sellersCount = new Set(input.items.map((i) => i.sellerId)).size;
  const totalBillableKg = sum(parcels.map((p) => p.billableKg));

  const baseAmount = sum(parcels.map((p) => priceForWeight(input.weightRanges, p.billableKg)));
  const lines: QuoteLine[] = [{ lineType: 'BASE', code: 'BASE', label: 'Transport', amount: baseAmount }];

  for (const s of input.surcharges) {
    const cond = s.appliesWhen ?? {};
    const matching = parcels.filter((p) => (!cond.fragile || p.fragile) && (!cond.oversize || p.oversize));
    if ((cond.fragile || cond.oversize) && matching.length === 0) continue;
    const v = dec(s.value);
    let amount: Dec;
    switch (s.calcType) {
      case 'FIXED': amount = v; break;
      case 'PERCENT': amount = baseAmount.times(v).dividedBy(100); break;
      case 'PER_KG': amount = v.times(sum(matching.map((p) => p.billableKg))); break;
      case 'PER_PARCEL': amount = v.times(matching.length); break;
    }
    if (cond.perSeller) amount = amount.times(sellersCount);
    lines.push({ lineType: s.lineType, code: s.code, label: s.label, amount: roundXof(amount) });
  }
  return { parcels, totalBillableKg, sellersCount, lines, total: sum(lines.map((l) => l.amount)) };
}

/** Marge logistique = frais facturés au client − coûts réels. */
export const logisticsMargin = (customerFee: MoneyInput, realCosts: MoneyInput[]): Dec => dec(customerFee).minus(sum(realCosts));
