import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@yianen/database';
import { PrismaService } from '../infra/prisma.service';
import type { ClientInfo } from '../security/client-info';

const SECRET_KEYS = /pass|token|secret|code|otp|hash|authorization|cookie/i;

/** Retire récursivement les valeurs sensibles avant écriture dans le journal. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[masqué]' : redact(v)]));
  }
  return typeof value === 'bigint' ? value.toString() : value;
}

export interface AuditEntry {
  action: string;
  resourceType: string;
  resourceId?: string | null;
  actorId?: bigint | null;
  actorRole?: string | null;
  before?: unknown;
  after?: unknown;
  client?: ClientInfo;
}

/** Journal des actions sensibles (table en ajout seul). Un échec d'écriture est journalisé mais ne bloque pas l'utilisateur. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');
  constructor(private readonly prisma: PrismaService) {}

  async log(e: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const db = tx ?? this.prisma.client;
    try {
      await db.auditLog.create({
        data: {
          action: e.action, resourceType: e.resourceType, resourceId: e.resourceId ?? null,
          actorId: e.actorId ?? null, actorRole: e.actorRole ?? null,
          before: e.before === undefined ? undefined : (redact(e.before) as Prisma.InputJsonValue),
          after: e.after === undefined ? undefined : (redact(e.after) as Prisma.InputJsonValue),
          ip: e.client?.ip ?? null, userAgent: e.client?.userAgent ?? null, requestId: e.client?.requestId ?? null,
        },
      });
    } catch (err) {
      if (tx) throw err; // dans une transaction métier, l'audit est obligatoire
      this.logger.error(`Écriture d'audit impossible (${e.action}) : ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
