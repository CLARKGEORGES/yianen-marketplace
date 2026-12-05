import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  DomainError, missingDocuments, nextSellerStatus, sellerApplicationEditable, slugify, unacceptedDocuments, type SellerAction, type SellerStatus,
} from '@yianen/domain';
import type { Prisma, Seller } from '@yianen/database';
import type { sellerApplicationSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { PermissionsService } from '../access/permissions.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { OutboxService } from '../platform/outbox.service';
import { SettingsService } from '../platform/settings.service';
import type { ClientInfo } from '../security/client-info';
import { UPLOAD_RULES, detectFileType } from '../storage/file-inspection';
import { DocumentScanner } from '../storage/scanner';
import { StorageService } from '../storage/storage.service';

type Application = z.output<typeof sellerApplicationSchema>;
const MAX_DOCUMENTS = 20;

export const domainToHttp = (e: unknown): never => {
  if (e instanceof DomainError) throw new ConflictException({ code: e.code, message: e.message });
  throw e;
};

/** Dossier vendeur : candidature, pièces justificatives, décisions de l'administration. */
@Injectable()
export class SellerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly scanner: DocumentScanner,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly perms: PermissionsService,
  ) {}

  async ofUser(userId: bigint) {
    return this.prisma.client.seller.findUnique({
      where: { userId },
      include: { store: { include: { pickupAddress: { include: { deliveryLocation: true } } } }, documents: { orderBy: { createdAt: 'asc' } }, validationHistory: { orderBy: { createdAt: 'asc' } } },
    });
  }

  private async uniqueStoreSlug(name: string, exceptStoreId?: bigint) {
    const base = slugify(name).slice(0, 100);
    for (let i = 0; i < 50; i++) {
      const candidate = i === 0 ? base : `${base}-${i + 1}`;
      const clash = await this.prisma.client.store.findUnique({ where: { slug: candidate } });
      if (!clash || clash.id === exceptStoreId) return candidate;
    }
    return `${base}-${ulid().slice(-6).toLowerCase()}`;
  }

  private history(tx: Prisma.TransactionClient, sellerId: bigint, from: SellerStatus | null, to: SellerStatus, actorId: bigint, reason?: string | null) {
    return tx.sellerValidationHistory.create({ data: { sellerId, fromStatus: from, toStatus: to, reason: reason ?? null, actorId } });
  }

  /** Crée ou met à jour la candidature (brouillon, compléments, ou nouvelle candidature après refus). */
  async upsertApplication(userId: bigint, input: Application, client: ClientInfo): Promise<Seller> {
    const location = await this.prisma.client.deliveryLocation.findUnique({ where: { id: BigInt(input.pickup.locationId) } });
    if (!location || !location.isServiceable) throw new UnprocessableEntityException({ code: 'LOCATION_INVALID', message: 'Commune de collecte inconnue ou non desservie' });
    const existing = await this.prisma.client.seller.findUnique({ where: { userId }, include: { store: true } });

    if (existing?.status === 'REJECTED') {
      const days = await this.settings.require<number>('seller.reapply_delay_days');
      const last = await this.prisma.client.sellerValidationHistory.findFirst({ where: { sellerId: existing.id, toStatus: 'REJECTED' }, orderBy: { createdAt: 'desc' } });
      if (last && last.createdAt.getTime() + days * 86_400_000 > Date.now()) {
        throw new ConflictException({ code: 'REAPPLY_TOO_EARLY', message: `Nouvelle candidature possible ${days} jours après le refus` });
      }
    } else if (existing && !sellerApplicationEditable(existing.status)) {
      throw new ConflictException({ code: 'APPLICATION_LOCKED', message: 'Dossier en cours d’examen ou déjà traité : modification impossible' });
    }

    const sellerData = { type: input.type, legalName: input.legalName, tradeName: input.tradeName ?? null, rccm: input.rccm ?? null, taxId: input.taxId ?? null };
    const addressData = {
      userId, recipientName: input.pickup.recipientName, phoneE164: input.pickup.phone, deliveryLocationId: location.id,
      street: input.pickup.street, landmark: input.pickup.landmark ?? null, label: 'Adresse de collecte',
    };
    const storeData = { name: input.store.name, description: input.store.description ?? null, email: input.store.email ?? null, phoneE164: input.store.phone ?? null };

    return this.prisma.client.$transaction(async (tx) => {
      if (!existing) {
        const address = await tx.address.create({ data: { publicId: ulid(), ...addressData } });
        const seller = await tx.seller.create({ data: { publicId: ulid(), userId, ...sellerData } });
        await tx.store.create({
          data: { publicId: ulid(), sellerId: seller.id, slug: await this.uniqueStoreSlug(input.store.name), ...storeData, status: 'HIDDEN', pickupAddressId: address.id, settings: { create: {} } },
        });
        await tx.sellerVerification.create({ data: { sellerId: seller.id, checklist: {} } });
        await this.history(tx, seller.id, null, 'DRAFT', userId);
        await this.audit.log({ action: 'seller.application_created', resourceType: 'seller', resourceId: seller.publicId, actorId: userId, after: sellerData, client }, tx);
        return seller;
      }
      let status = existing.status;
      if (status === 'REJECTED') {
        status = nextSellerStatus('REJECTED', 'REOPEN');
        await this.history(tx, existing.id, 'REJECTED', status, userId, 'Nouvelle candidature');
      }
      const seller = await tx.seller.update({ where: { id: existing.id }, data: { ...sellerData, status, version: { increment: 1 } } });
      if (existing.store?.pickupAddressId) await tx.address.update({ where: { id: existing.store.pickupAddressId }, data: addressData });
      await tx.store.update({ where: { sellerId: existing.id }, data: storeData });
      await this.audit.log({ action: 'seller.application_updated', resourceType: 'seller', resourceId: seller.publicId, actorId: userId, after: sellerData, client }, tx);
      return seller;
    }).catch(domainToHttp);
  }

  private async editableSellerOf(userId: bigint) {
    const seller = await this.prisma.client.seller.findUnique({ where: { userId } });
    if (!seller) throw new NotFoundException({ code: 'NO_APPLICATION', message: 'Aucune candidature vendeur' });
    if (!sellerApplicationEditable(seller.status)) throw new ConflictException({ code: 'APPLICATION_LOCKED', message: 'Dossier en cours d’examen ou déjà traité' });
    return seller;
  }

  /** Prépare l'envoi direct d'une pièce vers le stockage privé (formulaire présigné, 10 Mo max). */
  async requestDocumentUpload(userId: bigint, documentType: string) {
    const seller = await this.editableSellerOf(userId);
    if ((await this.prisma.client.sellerDocument.count({ where: { sellerId: seller.id } })) >= MAX_DOCUMENTS) {
      throw new ConflictException({ code: 'TOO_MANY_DOCUMENTS', message: `${MAX_DOCUMENTS} pièces maximum` });
    }
    const publicId = ulid();
    const key = `kyc/${seller.publicId}/${publicId}`;
    const doc = await this.prisma.client.sellerDocument.create({
      data: { publicId, sellerId: seller.id, documentType, s3Key: key, mime: 'application/octet-stream', sizeBytes: 0, sha256: '0'.repeat(64) },
    });
    const upload = await this.storage.presignUpload('private', key, UPLOAD_RULES.KYC_DOCUMENT.maxBytes);
    return { documentId: doc.publicId, upload };
  }

  /** Après l'envoi : vérification du type réel, empreinte et antivirus. Un fichier refusé est supprimé. */
  async confirmDocument(userId: bigint, documentPublicId: string, client: ClientInfo) {
    const seller = await this.editableSellerOf(userId);
    const doc = await this.prisma.client.sellerDocument.findFirst({ where: { publicId: documentPublicId, sellerId: seller.id } });
    if (!doc) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Pièce introuvable' });
    if (doc.scanStatus !== 'PENDING') return this.documentView(doc);

    const head = await this.storage.head('private', doc.s3Key);
    if (!head) throw new UnprocessableEntityException({ code: 'UPLOAD_MISSING', message: 'Fichier non reçu : renvoyez-le' });
    const reject = async (code: string, message: string, scanStatus: 'INFECTED' | 'ERROR' = 'ERROR') => {
      await this.storage.remove('private', doc.s3Key);
      await this.prisma.client.sellerDocument.update({ where: { id: doc.id }, data: { scanStatus, reviewStatus: 'REJECTED', reviewNote: message } });
      await this.audit.log({ action: `seller.document_${scanStatus === 'INFECTED' ? 'infected' : 'refused'}`, resourceType: 'seller_document', resourceId: doc.publicId, actorId: userId, after: { code }, client });
      throw new UnprocessableEntityException({ code, message });
    };
    if (head.size > UPLOAD_RULES.KYC_DOCUMENT.maxBytes) return reject('FILE_TOO_LARGE', 'Fichier trop volumineux (10 Mo maximum)');

    const data = await this.storage.read('private', doc.s3Key);
    const type = detectFileType(data.subarray(0, 16));
    if (!type || !UPLOAD_RULES.KYC_DOCUMENT.types.includes(type)) return reject('FILE_TYPE_NOT_ALLOWED', 'Formats acceptés : PDF, JPEG, PNG');
    const scan = await this.scanner.scan(data);
    if (scan.status === 'INFECTED') return reject('FILE_INFECTED', 'Fichier refusé : menace détectée par l’antivirus', 'INFECTED');
    if (scan.status === 'ERROR') throw new UnprocessableEntityException({ code: 'SCAN_UNAVAILABLE', message: 'Vérification antivirus momentanément indisponible, réessayez' });

    const updated = await this.prisma.client.sellerDocument.update({
      where: { id: doc.id },
      data: { mime: type, sizeBytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), scanStatus: 'CLEAN' },
    });
    await this.audit.log({ action: 'seller.document_uploaded', resourceType: 'seller_document', resourceId: doc.publicId, actorId: userId, after: { type: doc.documentType, mime: type, size: data.length }, client });
    return this.documentView(updated);
  }

  async deleteDocument(userId: bigint, documentPublicId: string) {
    const seller = await this.editableSellerOf(userId);
    const doc = await this.prisma.client.sellerDocument.findFirst({ where: { publicId: documentPublicId, sellerId: seller.id } });
    if (!doc) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Pièce introuvable' });
    if (doc.reviewStatus === 'ACCEPTED') throw new ConflictException({ code: 'DOCUMENT_ACCEPTED', message: 'Une pièce acceptée ne peut pas être supprimée' });
    await this.storage.remove('private', doc.s3Key).catch(() => undefined);
    await this.prisma.client.sellerDocument.delete({ where: { id: doc.id } });
  }

  async requiredDocuments(type: 'INDIVIDUAL' | 'COMPANY'): Promise<string[]> {
    const conf = await this.settings.require<Record<string, string[]>>('seller.required_documents');
    return conf[type] ?? [];
  }

  async submit(userId: bigint, client: ClientInfo) {
    const seller = await this.editableSellerOf(userId);
    const docs = await this.prisma.client.sellerDocument.findMany({ where: { sellerId: seller.id } });
    const missing = missingDocuments(await this.requiredDocuments(seller.type), docs);
    if (missing.length) throw new UnprocessableEntityException({ code: 'DOCUMENTS_MISSING', message: 'Pièces justificatives manquantes', details: { missing } });
    await this.prisma.client.$transaction(async (tx) => {
      const to = nextSellerStatus(seller.status, 'SUBMIT');
      // Mise à jour conditionnelle : deux soumissions simultanées ne créent pas deux transitions
      const { count } = await tx.seller.updateMany({ where: { id: seller.id, status: seller.status }, data: { status: to, submittedAt: new Date() } });
      if (count !== 1) throw new ConflictException({ code: 'CONCURRENT_UPDATE', message: 'Le dossier vient d’être modifié' });
      await this.history(tx, seller.id, seller.status, to, userId);
      await this.outbox.emit(tx, 'seller', seller.publicId, 'seller.submitted');
      await this.audit.log({ action: 'seller.submitted', resourceType: 'seller', resourceId: seller.publicId, actorId: userId, client }, tx);
    }).catch(domainToHttp);
  }

  // --------------------------------------------------------------- Administration

  async reviewDocument(actorId: bigint, sellerPublicId: string, documentPublicId: string, decision: 'ACCEPTED' | 'REJECTED', note: string | undefined, client: ClientInfo) {
    const doc = await this.prisma.client.sellerDocument.findFirst({ where: { publicId: documentPublicId, seller: { publicId: sellerPublicId } }, include: { seller: true } });
    if (!doc) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Pièce introuvable' });
    if (doc.seller.status !== 'PENDING') throw new ConflictException({ code: 'NOT_UNDER_REVIEW', message: 'Le dossier n’est pas en cours d’examen' });
    if (doc.scanStatus !== 'CLEAN') throw new ConflictException({ code: 'DOCUMENT_NOT_SCANNED', message: 'Pièce non vérifiée par l’antivirus' });
    await this.prisma.client.sellerDocument.update({ where: { id: doc.id }, data: { reviewStatus: decision, reviewNote: note ?? null, reviewerId: actorId, reviewedAt: new Date() } });
    await this.audit.log({ action: 'seller.document_reviewed', resourceType: 'seller_document', resourceId: doc.publicId, actorId, after: { decision, note }, client });
  }

  async transition(actor: { userId: bigint; platform: string[] }, sellerPublicId: string, action: Exclude<SellerAction, 'SUBMIT' | 'REOPEN'>, reason: string | undefined, client: ClientInfo) {
    const needed = ['SUSPEND', 'REACTIVATE', 'CLOSE'].includes(action) ? 'sellers:suspend' : 'sellers:approve';
    if (!actor.platform.includes(needed)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Vous n’avez pas les droits nécessaires pour cette action' });
    const seller = await this.prisma.client.seller.findUnique({ where: { publicId: sellerPublicId }, include: { documents: true } });
    if (!seller) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Vendeur introuvable' });

    let to: SellerStatus;
    try { to = nextSellerStatus(seller.status, action, reason); } catch (e) { return domainToHttp(e); }
    if (action === 'APPROVE') {
      const notAccepted = unacceptedDocuments(await this.requiredDocuments(seller.type), seller.documents);
      if (notAccepted.length) throw new UnprocessableEntityException({ code: 'DOCUMENTS_NOT_ACCEPTED', message: 'Toutes les pièces requises doivent être acceptées', details: { notAccepted } });
    }
    const freeze = action === 'SUSPEND' ? (await this.settings.get<boolean>('payout.freeze_on_suspension')) ?? true : undefined;

    await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.seller.updateMany({
        where: { id: seller.id, status: seller.status },
        data: {
          status: to, statusReason: reason ?? null,
          ...(action === 'APPROVE' ? { approvedAt: new Date(), approvedBy: actor.userId } : {}),
          ...(action === 'SUSPEND' ? { suspendedAt: new Date(), payoutsFrozen: freeze } : {}),
          ...(action === 'REACTIVATE' ? { suspendedAt: null, payoutsFrozen: false } : {}),
        },
      });
      if (count !== 1) throw new ConflictException({ code: 'CONCURRENT_UPDATE', message: 'Le dossier vient d’être modifié' });
      if (action === 'APPROVE') {
        const owner = await tx.role.findUniqueOrThrow({ where: { code: 'SELLER_OWNER' } });
        const has = await tx.userRole.findFirst({ where: { userId: seller.userId, roleId: owner.id, sellerId: seller.id } });
        if (!has) await tx.userRole.create({ data: { userId: seller.userId, roleId: owner.id, sellerId: seller.id, grantedBy: actor.userId } });
        await tx.sellerWallet.upsert({ where: { sellerId: seller.id }, update: {}, create: { sellerId: seller.id } });
        await tx.store.update({ where: { sellerId: seller.id }, data: { status: 'ACTIVE' } });
      }
      if (action === 'CLOSE') await tx.store.update({ where: { sellerId: seller.id }, data: { status: 'CLOSED' } });
      await this.history(tx, seller.id, seller.status, to, actor.userId, reason);
      await this.outbox.emit(tx, 'seller', seller.publicId, `seller.${action.toLowerCase()}`, { from: seller.status, to, reason: reason ?? null });
      await this.audit.log({ action: `seller.${action.toLowerCase()}`, resourceType: 'seller', resourceId: seller.publicId, actorId: actor.userId,
        before: { status: seller.status }, after: { status: to, reason }, client }, tx);
    });
    await this.perms.invalidate(seller.userId);
    return to;
  }

  documentView(d: { publicId: string; documentType: string; mime: string; sizeBytes: number; scanStatus: string; reviewStatus: string; reviewNote: string | null; createdAt: Date }) {
    return { id: d.publicId, documentType: d.documentType, mime: d.mime, sizeBytes: d.sizeBytes, scanStatus: d.scanStatus, reviewStatus: d.reviewStatus, reviewNote: d.reviewNote, createdAt: d.createdAt.toISOString() };
  }
}
