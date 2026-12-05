import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { FinanceError, postEntry } from '@yianen/commerce';
import { assertMakerChecker, dec, DomainError, payoutPaidEntry, validatePayoutRequest } from '@yianen/domain';
import { payoutMethodSchema, payoutPaidSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { API_ENV, type ApiEnv } from '../config/env';
import { PrismaService } from '../infra/prisma.service';
import { SettingsService } from '../platform/settings.service';
import { DataCipher } from '../security/crypto';
import { createHash } from 'node:crypto';

const OPEN = ['REQUESTED', 'PREPARED', 'APPROVED', 'PROCESSING'] as const;
const domain = (e: unknown) => (e instanceof DomainError ? new UnprocessableEntityException({ code: e.code, message: e.message }) : e);

/**
 * Reversements vendeurs, mode MANUAL_CONTROLLED (V1) : demande → préparation → approbation (autre personne)
 * → exécution hors plateforme puis saisie de la référence opérateur. Aucune API de reversement PSP n'est appelée
 * tant qu'elle n'est pas contractualisée et vérifiée.
 */
@Injectable()
export class PayoutService {
  private readonly cipher: DataCipher;
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, @Inject(API_ENV) env: ApiEnv) {
    this.cipher = new DataCipher(env.PAYOUT_DATA_KEY);
  }

  // ---------- Moyens de reversement
  async addMethod(sellerId: bigint, b: z.output<typeof payoutMethodSchema>) {
    const cooldown = await this.settings.require<number>('payout.method_change_cooldown_hours');
    if ((await this.prisma.client.sellerPayoutMethod.count({ where: { sellerId, status: { not: 'DISABLED' } } })) >= 5) throw new ConflictException({ code: 'TOO_MANY_METHODS', message: '5 moyens de reversement maximum' });
    const first = (await this.prisma.client.sellerPayoutMethod.count({ where: { sellerId, status: { not: 'DISABLED' } } })) === 0;
    return this.prisma.client.sellerPayoutMethod.create({
      data: {
        publicId: ulid(), sellerId, method: b.method, accountHolder: b.accountHolder, accountIdentifierEnc: this.cipher.encrypt(b.accountIdentifier),
        accountLast4: b.accountIdentifier.slice(-4), bankName: b.bankName ?? null, status: 'PENDING_VERIFICATION', isDefault: first,
        // Délai de sécurité : un moyen nouvellement ajouté n'est utilisable qu'après ce délai (protection en cas de compte compromis)
        cooldownUntil: new Date(Date.now() + cooldown * 3_600_000),
      },
    });
  }

  async disableMethod(sellerId: bigint, publicId: string) {
    const m = await this.prisma.client.sellerPayoutMethod.findFirst({ where: { publicId, sellerId } });
    if (!m) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Moyen de reversement introuvable' });
    if (await this.prisma.client.sellerPayout.count({ where: { payoutMethodId: m.id, status: { in: [...OPEN] } } })) throw new ConflictException({ code: 'METHOD_IN_USE', message: 'Un reversement en cours utilise ce moyen' });
    await this.prisma.client.sellerPayoutMethod.update({ where: { id: m.id }, data: { status: 'DISABLED', isDefault: false } });
  }

  /** Vérification par la finance (contrôle du titulaire auprès de l'opérateur) ; renvoie le numéro en clair à l'agent habilité uniquement. */
  async verifyMethod(publicId: string) {
    const m = await this.prisma.client.sellerPayoutMethod.findUnique({ where: { publicId } });
    if (!m) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Moyen de reversement introuvable' });
    const { count } = await this.prisma.client.sellerPayoutMethod.updateMany({ where: { id: m.id, status: 'PENDING_VERIFICATION' }, data: { status: 'ACTIVE', verifiedAt: new Date() } });
    if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Moyen déjà traité' });
    return m;
  }

  reveal(enc: string) {
    return this.cipher.decrypt(enc);
  }

  // ---------- Demandes
  async request(sellerId: bigint, userId: bigint, b: { amount: string; payoutMethodId: string }, idempotencyKey: string) {
    const mode = await this.settings.require<string>('payout.mode');
    if (mode !== 'MANUAL_CONTROLLED') throw new ServiceUnavailableException({ code: 'PAYOUT_MODE_UNSUPPORTED', message: `Mode de reversement « ${mode} » non disponible` });
    const minAmount = await this.settings.get<string | number>('payout.min_amount');
    const seller = await this.prisma.client.seller.findUniqueOrThrow({ where: { id: sellerId } });
    const freeze = (await this.settings.get<boolean>('payout.freeze_on_suspension')) ?? true;
    if (seller.status !== 'APPROVED' && (freeze || seller.status !== 'SUSPENDED')) throw new ForbiddenException({ code: 'PAYOUTS_FROZEN', message: 'Reversements suspendus pour cette boutique' });
    const method = await this.prisma.client.sellerPayoutMethod.findFirst({ where: { publicId: b.payoutMethodId, sellerId } });
    if (!method || method.status !== 'ACTIVE') throw new UnprocessableEntityException({ code: 'METHOD_NOT_ACTIVE', message: 'Moyen de reversement non vérifié ou désactivé' });
    if (method.cooldownUntil && method.cooldownUntil > new Date()) throw new UnprocessableEntityException({ code: 'METHOD_COOLDOWN', message: `Moyen utilisable à partir du ${method.cooldownUntil.toISOString()}` });
    const key = createHash('sha256').update(`${sellerId}:${idempotencyKey}`).digest('hex');
    const existing = await this.prisma.client.sellerPayout.findUnique({ where: { idempotencyKey: key }, include: { payoutMethod: true } });
    if (existing) {
      if (!existing.amount.equals(b.amount) || existing.payoutMethodId !== method.id) throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Cette clé a déjà servi pour une autre demande' });
      return existing;
    }
    return this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT IGNORE INTO seller_wallets (seller_id, currency, updated_at) VALUES (${sellerId}, 'XOF', NOW(3))`;
      const [w] = await tx.$queryRaw<{ available_amount: string; debt_amount: string }[]>`SELECT CAST(available_amount AS CHAR) available_amount, CAST(debt_amount AS CHAR) debt_amount FROM seller_wallets WHERE seller_id = ${sellerId} FOR UPDATE`;
      const open = await tx.sellerPayout.aggregate({ where: { sellerId, status: { in: [...OPEN] } }, _sum: { amount: true } });
      try {
        validatePayoutRequest({ amount: b.amount, available: dec(w!.available_amount).minus(dec(open._sum.amount?.toString() ?? 0)), sellerDebt: w!.debt_amount, minAmount });
      } catch (e) { throw domain(e); }
      return tx.sellerPayout.create({ data: { publicId: ulid(), sellerId, payoutMethodId: method.id, amount: b.amount, status: 'REQUESTED', idempotencyKey: key, requestedBy: userId }, include: { payoutMethod: true } });
    });
  }

  async cancelBySeller(sellerId: bigint, publicId: string) {
    const p = await this.prisma.client.sellerPayout.findFirst({ where: { publicId, sellerId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Reversement introuvable' });
    const { count } = await this.prisma.client.sellerPayout.updateMany({ where: { id: p.id, status: 'REQUESTED' }, data: { status: 'CANCELLED' } });
    if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Le reversement est déjà en traitement' });
  }

  // ---------- Traitement par la finance
  private async load(publicId: string) {
    const p = await this.prisma.client.sellerPayout.findUnique({ where: { publicId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Reversement introuvable' });
    return p;
  }
  private async move(id: bigint, from: string[], data: Record<string, unknown>) {
    const { count } = await this.prisma.client.sellerPayout.updateMany({ where: { id, status: { in: from as never } }, data });
    if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Statut du reversement incompatible' });
  }

  async prepare(publicId: string, actorId: bigint) {
    const p = await this.load(publicId);
    await this.move(p.id, ['REQUESTED'], { status: 'PREPARED', preparedBy: actorId });
  }

  async approve(publicId: string, actorId: bigint) {
    const p = await this.load(publicId);
    if (!p.preparedBy) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Reversement non préparé' });
    try { assertMakerChecker(p.preparedBy.toString(), actorId.toString()); } catch (e) {
      throw new ForbiddenException({ code: 'MAKER_CHECKER', message: (e as Error).message });
    }
    await this.move(p.id, ['PREPARED'], { status: 'APPROVED', approvedBy: actorId });
  }

  /** Exécution constatée : la référence de l'opérateur est obligatoire ; l'écriture comptable est passée une seule fois. */
  async markPaid(publicId: string, actorId: bigint, b: z.output<typeof payoutPaidSchema>) {
    const p = await this.load(publicId);
    return this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.sellerPayout.updateMany({ where: { id: p.id, status: 'APPROVED' }, data: { status: 'PAID', operatorReference: b.operatorReference, paidAt: new Date() } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Seul un reversement approuvé peut être marqué payé' });
      const attempt = (await tx.payoutTransaction.count({ where: { payoutId: p.id } })) + 1;
      await tx.payoutTransaction.create({ data: { payoutId: p.id, attemptNo: attempt, status: 'PAID', request: { mode: 'MANUAL_CONTROLLED', sourceAccount: b.sourceAccount }, response: { operatorReference: b.operatorReference, recordedBy: actorId.toString() } } });
      try {
        const lines = payoutPaidEntry(p.amount.toFixed(0), p.sellerId.toString(), b.sourceAccount).map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, sellerId: l.sellerId ? p.sellerId : undefined }));
        await postEntry(tx, { eventType: 'payout.paid', refType: 'seller_payout', refId: p.id, description: `Reversement ${p.publicId} — réf. ${b.operatorReference}`, idempotencyKey: `payout:${p.id}:paid`, createdBy: actorId, lines, paidOut: { sellerId: p.sellerId, amount: p.amount.toFixed(2) } });
      } catch (e) {
        // Contrainte SQL : un solde disponible ne peut jamais devenir négatif
        if (e instanceof FinanceError && e.code === 'INSUFFICIENT_FUNDS') throw new ConflictException({ code: 'INSUFFICIENT_AVAILABLE', message: 'Solde disponible insuffisant (retenue ou ajustement intervenu depuis la demande)' });
        throw domain(e);
      }
    });
  }

  async fail(publicId: string, actorId: bigint, reason: string) {
    const p = await this.load(publicId);
    await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.sellerPayout.updateMany({ where: { id: p.id, status: { in: ['REQUESTED', 'PREPARED', 'APPROVED', 'PROCESSING'] } }, data: { status: 'FAILED', failureReason: reason } });
      if (count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Statut du reversement incompatible' });
      const attempt = (await tx.payoutTransaction.count({ where: { payoutId: p.id } })) + 1;
      await tx.payoutTransaction.create({ data: { payoutId: p.id, attemptNo: attempt, status: 'FAILED', response: { reason, recordedBy: actorId.toString() } } });
    });
  }
}
