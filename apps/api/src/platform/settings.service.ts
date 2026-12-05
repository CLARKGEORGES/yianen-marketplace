import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../infra/prisma.service';

/** Paramètres métier administrables (table business_settings). */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async get<T>(key: string): Promise<T | null> {
    const s = await this.prisma.client.businessSetting.findUnique({ where: { key } });
    return (s?.value ?? null) as T | null;
  }

  /** Paramètre obligatoire : erreur explicite tant que l'administration ne l'a pas renseigné. */
  async require<T>(key: string): Promise<T> {
    const v = await this.get<T>(key);
    if (v === null || v === undefined) {
      throw new ServiceUnavailableException({ code: 'SETTING_MISSING', message: `Paramètre « ${key} » non configuré par l’administration` });
    }
    return v;
  }
}
