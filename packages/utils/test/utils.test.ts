import { formatDateTimeAbidjan, formatXof, parseCiPhone } from '../src';

describe('formatXof', () => {
  it('formate en FCFA avec séparateur de milliers', () => {
    expect(formatXof('12500.00')).toBe('12 500 FCFA');
    expect(formatXof(1234567.5)).toBe('1 234 568 FCFA');
    expect(formatXof(999)).toBe('999 FCFA');
    expect(formatXof(-2500, { withCurrency: false })).toBe('-2 500');
  });
});

describe('formatDateTimeAbidjan', () => {
  it('affiche l’heure d’Abidjan (UTC+0)', () => {
    expect(formatDateTimeAbidjan(new Date('2026-11-25T15:23:00Z'))).toBe('25/11/2026 15:23');
  });
});

describe('parseCiPhone', () => {
  it.each([
    ['07 07 12 34 56', 'ORANGE'], ['+225 05 44 55 66 77', 'MTN'], ['00225-0102030405', 'MOOV'], ['27.22.44.55.66', 'FIXED'],
  ])('%s → %s', (input, op) => {
    const p = parseCiPhone(input)!;
    expect(p.operator).toBe(op);
    expect(p.e164).toMatch(/^\+225\d{10}$/);
  });
  it('format national lisible', () => expect(parseCiPhone('0707123456')!.national).toBe('07 07 12 34 56'));
  it('rejette les numéros invalides', () => {
    expect(parseCiPhone('0707')).toBeNull();
    expect(parseCiPhone('0907123456')).toBeNull();
    expect(parseCiPhone('+33612345678')).toBeNull();
  });
});
