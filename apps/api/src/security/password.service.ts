import { Injectable } from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';

// Paramètres argon2id recommandés par l'OWASP (m = 19 Mio, t = 2, p = 1).
const OPTIONS = { algorithm: Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  async verify(hashValue: string, password: string): Promise<boolean> {
    try {
      return await verify(hashValue, password);
    } catch {
      return false;
    }
  }

  /** Vérification factice : même durée qu'une vraie (empêche de deviner l'existence d'un compte au chronomètre). */
  async dummyVerify(password: string): Promise<false> {
    this.dummyHash ??= hash('yianen-dummy-password-0', OPTIONS);
    await verify(await this.dummyHash, password).catch(() => false);
    return false;
  }
}
