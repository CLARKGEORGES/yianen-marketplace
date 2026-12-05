import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** Jeton aléatoire opaque (256 bits par défaut), encodé base64url. */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');
export const sha256Hex = (value: string): string => createHash('sha256').update(value).digest('hex');
export const hmacHex = (key: string, value: string): string => createHmac('sha256', key).update(value).digest('hex');

/** Comparaison en temps constant de deux empreintes hexadécimales. */
export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

/** Code OTP à 6 chiffres (générateur cryptographique, distribution uniforme). */
export const randomOtp = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

/**
 * Chiffrement applicatif AES-256-GCM (données sensibles : numéros de reversement).
 * Format : v1.<iv base64url>.<tag base64url>.<chiffré base64url> — le préfixe de version permet la rotation de clé.
 */
export class DataCipher {
  private readonly key: Buffer;
  constructor(keyBase64: string) {
    this.key = Buffer.from(keyBase64, 'base64');
    if (this.key.length !== 32) throw new Error('Clé de chiffrement invalide (32 octets attendus)');
  }
  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
  }
  decrypt(payload: string): string {
    const [v, iv, tag, data] = payload.split('.');
    if (v !== 'v1' || !iv || !tag || !data) throw new Error('Format chiffré inconnu');
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  }
}
