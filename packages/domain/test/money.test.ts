import { allocateProRata, dec, roundXof, sum, toDb, DomainError } from '../src/money';

describe('money', () => {
  it('arrondit à l’unité FCFA, demi vers le haut, symétrique', () => {
    expect(roundXof('1234.5').toString()).toBe('1235');
    expect(roundXof('1234.49').toString()).toBe('1234');
    expect(roundXof('-10.5').toString()).toBe('-11');
  });

  it('évite les erreurs de virgule flottante', () => {
    expect(dec(0.1).plus(0.2).equals(0.3)).toBe(true);
    expect(sum(['0.10', '0.20', 0.3]).toFixed(2)).toBe('0.60');
  });

  it('formate pour DECIMAL(15,2)', () => {
    expect(toDb(15000)).toBe('15000.00');
  });

  it('refuse un montant non fini', () => {
    expect(() => dec('abc')).toThrow();
    expect(() => dec(Infinity)).toThrow(DomainError);
  });

  describe('allocateProRata', () => {
    it('répartit exactement le total, reliquat à la plus grosse part', () => {
      const parts = allocateProRata(1000, [3000, 3000, 4000]);
      expect(parts.map(String)).toEqual(['300', '300', '400']);
      const odd = allocateProRata(100, [1, 1, 1]);
      expect(odd.map(String)).toEqual(['34', '33', '33']);
      expect(sum(odd).toString()).toBe('100');
    });

    it('distribue plusieurs unités de reliquat par ordre de poids', () => {
      const p = allocateProRata(10, [1, 2, 4]); // 1.43 / 2.86 / 5.71
      expect(p.map(String)).toEqual(['1', '3', '6']);
      expect(sum(p).toString()).toBe('10');
    });

    it('gère un total nul', () => {
      expect(allocateProRata(0, [5, 5]).map(String)).toEqual(['0', '0']);
    });

    it('rejette les entrées invalides', () => {
      expect(() => allocateProRata(10.5, [1])).toThrow(/entier positif/);
      expect(() => allocateProRata(-1, [1])).toThrow(/entier positif/);
      expect(() => allocateProRata(10, [])).toThrow(/Aucune ligne/);
      expect(() => allocateProRata(10, [1, -1])).toThrow(/négatif/);
      expect(() => allocateProRata(10, [0, 0])).toThrow(/nulle/);
    });
  });
});
