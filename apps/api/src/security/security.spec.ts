import { redact } from '../audit/audit.service';
import { DataCipher, hmacHex, randomOtp, randomToken, safeEqualHex, sha256Hex } from './crypto';

describe('primitives cryptographiques', () => {
  it('jetons aléatoires de 256 bits, uniques', () => {
    const t = new Set(Array.from({ length: 1000 }, () => randomToken()));
    expect(t.size).toBe(1000);
    expect(Buffer.from([...t][0]!, 'base64url')).toHaveLength(32);
  });
  it('codes OTP à 6 chiffres, zéros initiaux conservés', () => {
    for (let i = 0; i < 2000; i++) expect(randomOtp()).toMatch(/^\d{6}$/);
  });
  it('comparaison en temps constant', () => {
    expect(safeEqualHex(sha256Hex('a'), sha256Hex('a'))).toBe(true);
    expect(safeEqualHex(sha256Hex('a'), sha256Hex('b'))).toBe(false);
    expect(safeEqualHex('', '')).toBe(false);
    expect(safeEqualHex('ab', 'abcd')).toBe(false);
  });
  it('HMAC dépendant de la clé (poivre)', () => {
    expect(hmacHex('k1', 'x')).not.toBe(hmacHex('k2', 'x'));
  });
  it('chiffrement AES-256-GCM : aléa par message, altération détectée, mauvaise clé refusée', () => {
    const key = Buffer.alloc(32, 7).toString('base64');
    const c = new DataCipher(key);
    const a = c.encrypt('+2250707123456');
    expect(a).toMatch(/^v1\./);
    expect(a).not.toContain('0707123456');
    expect(c.encrypt('+2250707123456')).not.toBe(a);
    expect(c.decrypt(a)).toBe('+2250707123456');
    const parts = a.split('.');
    const tampered = [parts[0], parts[1], parts[2], Buffer.from('autre').toString('base64url')].join('.');
    expect(() => c.decrypt(tampered)).toThrow();
    expect(() => new DataCipher(Buffer.alloc(32, 8).toString('base64')).decrypt(a)).toThrow();
    expect(() => c.decrypt('v0.a.b.c')).toThrow('Format chiffré inconnu');
    expect(() => new DataCipher('court')).toThrow('Clé de chiffrement invalide');
  });
});

describe('journal d’audit', () => {
  it('masque les champs sensibles à toute profondeur', () => {
    expect(redact({ password: 'x', nested: { refreshToken: 'y', ok: 1n }, list: [{ otpCode: '1' }], name: 'Aya' })).toEqual({
      password: '[masqué]', nested: { refreshToken: '[masqué]', ok: '1' }, list: [{ otpCode: '[masqué]' }], name: 'Aya',
    });
  });
});
