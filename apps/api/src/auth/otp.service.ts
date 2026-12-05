import { HttpException, HttpStatus, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { OtpPurpose } from '@yianen/database';
import { API_ENV, type ApiEnv } from '../config/env';
import { PrismaService } from '../infra/prisma.service';
import { hmacHex, randomOtp, safeEqualHex } from '../security/crypto';

export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

/** Canal d'envoi des codes. Fournisseurs réels (SMS, e-mail, WhatsApp) : Phase 13. */
export abstract class OtpSender {
  abstract send(target: string, channel: 'email' | 'sms', code: string, purpose: OtpPurpose): Promise<void>;
}

/** DEVELOPMENT uniquement (refusé par la validation de configuration ailleurs). */
export class LogOtpSender extends OtpSender {
  private readonly logger = new Logger('OTP');
  async send(target: string, channel: 'email' | 'sms', code: string, purpose: OtpPurpose) {
    this.logger.warn(`[DEVELOPMENT] Code ${purpose} pour ${target} (${channel}) : ${code}`);
  }
}

export class DisabledOtpSender extends OtpSender {
  async send(): Promise<void> {
    throw new ServiceUnavailableException({ code: 'OTP_DELIVERY_UNAVAILABLE', message: 'L’envoi de codes n’est pas encore configuré sur cet environnement.' });
  }
}

/**
 * Codes à usage unique : 6 chiffres, valables 10 min, 5 essais, stockés sous forme d'empreinte HMAC (poivre serveur).
 * La consommation est atomique : un code ne peut servir qu'une fois, même en requêtes simultanées.
 */
@Injectable()
export class OtpService {
  constructor(@Inject(API_ENV) private readonly env: ApiEnv, private readonly prisma: PrismaService, private readonly sender: OtpSender) {}

  private digest(target: string, purpose: OtpPurpose, code: string) {
    return hmacHex(this.env.OTP_PEPPER, `${purpose}:${target}:${code}`);
  }

  async issue(target: string, channel: 'email' | 'sms', purpose: OtpPurpose, userId: bigint | null): Promise<void> {
    const last = await this.prisma.client.otpCode.findFirst({ where: { target, purpose }, orderBy: { createdAt: 'desc' } });
    if (last && Date.now() - last.createdAt.getTime() < OTP_RESEND_COOLDOWN_SECONDS * 1000) {
      throw new HttpException({ code: 'OTP_COOLDOWN', message: 'Un code vient d’être envoyé. Patientez une minute avant d’en demander un autre.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const code = randomOtp();
    await this.prisma.client.$transaction([
      // Un seul code valide à la fois par cible et usage
      this.prisma.client.otpCode.updateMany({ where: { target, purpose, consumedAt: null }, data: { consumedAt: new Date() } }),
      this.prisma.client.otpCode.create({
        data: { target, purpose, userId, codeHash: this.digest(target, purpose, code), expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60_000) },
      }),
    ]);
    await this.sender.send(target, channel, code, purpose);
  }

  /** Vrai si le code est correct ; le code est alors consommé. Chaque échec compte un essai. */
  async consume(target: string, purpose: OtpPurpose, code: string): Promise<boolean> {
    const otp = await this.prisma.client.otpCode.findFirst({
      where: { target, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.attempts >= OTP_MAX_ATTEMPTS) return false;
    if (!safeEqualHex(otp.codeHash, this.digest(target, purpose, code))) {
      await this.prisma.client.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      return false;
    }
    const { count } = await this.prisma.client.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
    return count === 1;
  }
}
