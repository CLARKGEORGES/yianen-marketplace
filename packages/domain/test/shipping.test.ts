import { codAmountForShipment, compareRemittance, generateTrackingNumber, isValidTrackingNumber, nextShipmentStatus, nextSubOrderStatus, validatePacking } from '../src';

describe('colis : transitions', () => {
  const c0 = { attempts: 0, maxAttempts: 3 };
  it('parcours nominal', () => {
    expect(nextShipmentStatus('PACKED', 'ASSIGN', c0)).toBe('ASSIGNED');
    expect(nextShipmentStatus('ASSIGNED', 'START', c0)).toBe('OUT_FOR_DELIVERY');
    expect(nextShipmentStatus('OUT_FOR_DELIVERY', 'DELIVER', c0)).toBe('DELIVERED');
  });
  it('échecs : nouvelle tentative puis retour à la dernière', () => {
    expect(nextShipmentStatus('OUT_FOR_DELIVERY', 'FAIL', c0)).toBe('FAILED_ATTEMPT');
    expect(nextShipmentStatus('FAILED_ATTEMPT', 'ASSIGN', { attempts: 1, maxAttempts: 3 })).toBe('ASSIGNED');
    expect(nextShipmentStatus('OUT_FOR_DELIVERY', 'FAIL', { attempts: 2, maxAttempts: 3 })).toBe('RETURNING');
    expect(nextShipmentStatus('FAILED_ATTEMPT', 'GIVE_UP', c0)).toBe('RETURNING');
    expect(nextShipmentStatus('RETURNING', 'RECEIVE_RETURN', c0)).toBe('RETURNED');
    expect(() => nextShipmentStatus('OUT_FOR_DELIVERY', 'FAIL', { attempts: 0, maxAttempts: null })).toThrow('non paramétré');
  });
  it('désaffectation et fin de tournée sans passage : retour à l’état précédent', () => {
    expect(nextShipmentStatus('ASSIGNED', 'UNASSIGN', c0)).toBe('PACKED');
    expect(nextShipmentStatus('ASSIGNED', 'UNASSIGN', { attempts: 1 })).toBe('FAILED_ATTEMPT');
    expect(nextShipmentStatus('OUT_FOR_DELIVERY', 'RELEASE', c0)).toBe('PACKED');
    expect(nextShipmentStatus('PACKED', 'CANCEL', c0)).toBe('CANCELLED');
    expect(() => nextShipmentStatus('DELIVERED', 'FAIL', c0)).toThrow('impossible');
  });
});

describe('sous-commande : étapes logistiques', () => {
  it('collecte → hub → contrôle → livraison', () => {
    expect(nextSubOrderStatus('READY_FOR_PICKUP', 'PICK_UP')).toBe('PICKED_UP');
    expect(nextSubOrderStatus('PICKED_UP', 'RECEIVE_AT_HUB')).toBe('AT_HUB');
    expect(nextSubOrderStatus('AT_HUB', 'QC_PASS')).toBe('QC_PASSED');
    expect(nextSubOrderStatus('QC_PASSED', 'DISPATCH')).toBe('OUT_FOR_DELIVERY');
    expect(nextSubOrderStatus('OUT_FOR_DELIVERY', 'DELIVER')).toBe('DELIVERED');
    expect(nextSubOrderStatus('OUT_FOR_DELIVERY', 'BACK_TO_HUB')).toBe('QC_PASSED');
  });
  it('contrôle qualité refusé et échec de livraison : motif obligatoire', () => {
    expect(() => nextSubOrderStatus('AT_HUB', 'QC_FAIL')).toThrow('motif');
    expect(nextSubOrderStatus('AT_HUB', 'QC_FAIL', 'Écran fissuré')).toBe('QC_FAILED');
    expect(nextSubOrderStatus('QC_FAILED', 'CANCEL', 'Article défectueux')).toBe('CANCELLED');
    expect(nextSubOrderStatus('OUT_FOR_DELIVERY', 'FAIL_DELIVERY', 'Client absent')).toBe('DELIVERY_FAILED');
    expect(nextSubOrderStatus('DELIVERY_FAILED', 'DISPATCH')).toBe('OUT_FOR_DELIVERY');
    expect(nextSubOrderStatus('DELIVERY_FAILED', 'RETURN_TO_SELLER')).toBe('RETURNED_TO_SELLER');
    expect(() => nextSubOrderStatus('PENDING_SELLER', 'PICK_UP')).toThrow('impossible');
  });
});

describe('numéro de suivi', () => {
  it('format, contrôle et détection des fautes de frappe', () => {
    let i = 0;
    const seq = [3, 17, 0, 31, 9, 22, 5, 14, 28, 1];
    const n = generateTrackingNumber(() => seq[i++ % seq.length]!);
    expect(n).toMatch(/^YN[0-9A-Z*~$=]{11}$/);
    expect(isValidTrackingNumber(n)).toBe(true);
    expect(isValidTrackingNumber(n.toLowerCase())).toBe(true);
    const typo = n.slice(0, 5) + (n[5] === 'A' ? 'B' : 'A') + n.slice(6);
    expect(isValidTrackingNumber(typo)).toBe(false);
    const swapped = n.slice(0, 2) + n[3] + n[2] + n.slice(4);
    if (n[2] !== n[3]) expect(isValidTrackingNumber(swapped)).toBe(false);
    expect(isValidTrackingNumber('YN123')).toBe(false);
    for (let k = 0; k < 200; k++) expect(isValidTrackingNumber(generateTrackingNumber((m) => Math.floor(Math.random() * m)))).toBe(true);
  });
});

describe('emballage', () => {
  const expected = [{ orderItemId: 'A', quantity: 2 }, { orderItemId: 'B', quantity: 1 }];
  it('chaque article exactement une fois, colis non vides', () => {
    expect(() => validatePacking(expected, [{ items: [{ orderItemId: 'A', quantity: 1 }, { orderItemId: 'B', quantity: 1 }] }, { items: [{ orderItemId: 'A', quantity: 1 }] }])).not.toThrow();
    expect(() => validatePacking(expected, [])).toThrow('Au moins un colis');
    expect(() => validatePacking(expected, [{ items: [] }])).toThrow('Colis vide');
    expect(() => validatePacking(expected, [{ items: [{ orderItemId: 'A', quantity: 2 }] }])).toThrow('0 emballé(s) pour 1');
    expect(() => validatePacking(expected, [{ items: [{ orderItemId: 'A', quantity: 3 }, { orderItemId: 'B', quantity: 1 }] }])).toThrow('3 emballé(s) pour 2');
    expect(() => validatePacking(expected, [{ items: [{ orderItemId: 'C', quantity: 1 }] }])).toThrow('étranger');
    expect(() => validatePacking(expected, [{ items: [{ orderItemId: 'A', quantity: 0 }] }])).toThrow('Quantité invalide');
  });
});

describe('paiement à la livraison', () => {
  it('montant à encaisser : frais de livraison sur le premier envoi seulement', () => {
    expect(codAmountForShipment(['15000', '8000'], '2500', true).toNumber()).toBe(25500);
    expect(codAmountForShipment(['8000'], '2500', false).toNumber()).toBe(8000);
  });
  it('remise de caisse : écart détecté dans les deux sens', () => {
    expect(compareRemittance('25500', '25500')).toMatchObject({ status: 'REMITTED' });
    expect(compareRemittance('25500', '25000').shortfall.toNumber()).toBe(500);
    expect(compareRemittance('25500', '26000')).toMatchObject({ status: 'DISCREPANCY' });
    expect(compareRemittance('25500', '26000').surplus.toNumber()).toBe(500);
    expect(() => compareRemittance('100', '-1')).toThrow('négatif');
  });
});
