import {
  billableWeightKg, computeDeliveryQuote, logisticsMargin, planParcels, priceForWeight, QuoteInput, volumetricWeightKg, WeightRange,
} from '../src/logistics';

// Grille ILLUSTRATIVE pour les tests uniquement — les vrais tarifs sont saisis par l'administration.
const ranges: WeightRange[] = [
  { minKg: 0, maxKg: 2, basePrice: 1000 },
  { minKg: 2, maxKg: 5, basePrice: 1500 },
  { minKg: 5, maxKg: null, basePrice: 2500, pricePerExtraKg: 200 },
];
const dims = (l: number, w: number, h: number) => ({ lengthCm: l, widthCm: w, heightCm: h });

describe('poids', () => {
  it('poids volumétrique = L×l×H / coefficient', () => {
    expect(volumetricWeightKg(dims(40, 30, 20), 5000).toString()).toBe('4.8');
    expect(volumetricWeightKg(dims(10, 10, 10), 6000).toString()).toBe('0.167');
  });
  it('exige un coefficient paramétré et valide', () => {
    expect(() => volumetricWeightKg(dims(1, 1, 1), null)).toThrow(expect.objectContaining({ code: 'SETTING_MISSING' }));
    expect(() => volumetricWeightKg(dims(1, 1, 1), 0)).toThrow(/invalide/);
    expect(() => volumetricWeightKg(dims(1, 1, 1), 50.5)).toThrow(/invalide/);
    expect(() => volumetricWeightKg(dims(0, 1, 1), 5000)).toThrow(/Dimensions/);
  });
  it('poids facturable = MAX(réel, volumétrique), arrondi à la tranche', () => {
    expect(billableWeightKg(1, '4.8').toString()).toBe('4.8');
    expect(billableWeightKg(6, '4.8').toString()).toBe('6');
    expect(billableWeightKg('1.2', '0.3', '0.5').toString()).toBe('1.5');
    expect(billableWeightKg('1.5', '0.3', '0.5').toString()).toBe('1.5');
  });
  it('rejette poids et pas invalides', () => {
    expect(() => billableWeightKg(0, 1)).toThrow(/Poids réel/);
    expect(() => billableWeightKg(1, 1, 0)).toThrow(/Pas/);
  });
});

describe('priceForWeight', () => {
  it('sélectionne la tranche (min inclus, max exclu)', () => {
    expect(priceForWeight(ranges, '1.9').toString()).toBe('1000');
    expect(priceForWeight(ranges, 2).toString()).toBe('1500');
  });
  it('facture chaque kg entamé au-delà dans la tranche ouverte', () => {
    expect(priceForWeight(ranges, 5).toString()).toBe('2500');
    expect(priceForWeight(ranges, '7.2').toString()).toBe('3100'); // 2500 + 3 × 200
  });
  it('tranche ouverte sans prix au kg', () => {
    expect(priceForWeight([{ minKg: 0, maxKg: null, basePrice: 900 }], 50).toString()).toBe('900');
  });
  it('erreur si aucun intervalle ne couvre le poids', () => {
    expect(() => priceForWeight([{ minKg: 1, maxKg: 2, basePrice: 1 }], '0.5')).toThrow(/Aucune tranche/);
  });
});

describe('planParcels — regroupement multi-vendeurs', () => {
  const base = { volumetricDivisor: 5000, weightRoundingStepKg: '0.5' };
  const items = [
    { sellerId: 'S1', quantity: 2, weightKg: '0.4', dims: dims(20, 15, 10) },
    { sellerId: 'S2', quantity: 1, weightKg: '1.1', dims: dims(30, 20, 10) },
    { sellerId: 'S3', quantity: 1, weightKg: 3, dims: dims(50, 40, 30), fragile: true },
    { sellerId: 'S3', quantity: 1, weightKg: 9, dims: dims(120, 60, 60), oversize: true },
  ];
  it('consolide les articles standards de plusieurs vendeurs dans un seul colis', () => {
    const parcels = planParcels({ ...base, items, consolidationEnabled: true });
    expect(parcels).toHaveLength(3);
    expect(parcels[0]).toMatchObject({ sellerIds: ['S1', 'S2'], fragile: false });
    expect(parcels[0]!.billableKg.toString()).toBe('2.5'); // réel 1.9 < vol 2.4 -> tranche 2.5
    expect(parcels[1]).toMatchObject({ sellerIds: ['S3'], fragile: true });
    expect(parcels[2]).toMatchObject({ sellerIds: ['S3'], oversize: true });
  });
  it('un colis par vendeur sans consolidation', () => {
    expect(planParcels({ ...base, items: items.slice(0, 2), consolidationEnabled: false })).toHaveLength(2);
  });
  it('rejette panier vide et quantités invalides', () => {
    expect(() => planParcels({ ...base, items: [], consolidationEnabled: true })).toThrow(/Aucun article/);
    expect(() => planParcels({ ...base, items: [{ ...items[0]!, quantity: 0 }], consolidationEnabled: true })).toThrow(/Quantité/);
  });
});

describe('computeDeliveryQuote', () => {
  const input: QuoteInput = {
    items: [
      { sellerId: 'S1', quantity: 1, weightKg: 1, dims: dims(20, 20, 10) },
      { sellerId: 'S2', quantity: 1, weightKg: '0.5', dims: dims(20, 20, 10) },
      { sellerId: 'S2', quantity: 1, weightKg: 2, dims: dims(30, 30, 30), fragile: true },
    ],
    weightRanges: ranges,
    volumetricDivisor: 5000,
    weightRoundingStepKg: '0.5',
    consolidationEnabled: true,
    surcharges: [
      { code: 'PICKUP', label: 'Collecte', lineType: 'PICKUP', calcType: 'FIXED', value: 300, appliesWhen: { perSeller: true } },
      { code: 'PREP', label: 'Préparation', lineType: 'PREPARATION', calcType: 'PER_PARCEL', value: 100 },
      { code: 'FUEL', label: 'Carburant', lineType: 'TRANSPORT', calcType: 'PERCENT', value: 10 },
      { code: 'FRAGILE', label: 'Fragile', lineType: 'SURCHARGE', calcType: 'PER_KG', value: '50', appliesWhen: { fragile: true } },
      { code: 'OVERSIZE', label: 'Hors gabarit', lineType: 'SURCHARGE', calcType: 'FIXED', value: 5000, appliesWhen: { oversize: true } },
    ],
  };

  it('calcule transport + suppléments sans aucune valeur en dur', () => {
    const q = computeDeliveryQuote(input);
    // colis 1 (S1+S2 standards) : réel 1.5, vol 1.6 -> 2 kg -> 1500 ; colis 2 (fragile) : réel 2, vol 5.4 -> 5.5 -> 2500 + 1×200 = 2700
    expect(q.parcels).toHaveLength(2);
    expect(q.sellersCount).toBe(2);
    expect(q.totalBillableKg.toString()).toBe('7.5');
    const byCode = Object.fromEntries(q.lines.map((l) => [l.code, l.amount.toString()]));
    expect(byCode).toEqual({ BASE: '4200', PICKUP: '600', PREP: '200', FUEL: '420', FRAGILE: '275' });
    expect(q.total.toString()).toBe('5695');
  });

  it('refuse un devis sans grille active', () => {
    expect(() => computeDeliveryQuote({ ...input, weightRanges: [] })).toThrow(expect.objectContaining({ code: 'RATE_CARD_MISSING' }));
  });

  it('marge logistique = frais facturés − coûts réels', () => {
    expect(logisticsMargin(5695, [3000, '1200.50']).toString()).toBe('1494.5');
  });
});
