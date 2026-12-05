import { Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { documentRequestSchema, sellerApplicationSchema, ulidSchema } from '@yianen/validation';
import type { z } from 'zod';
import { CurrentUser, type AuthUser } from '../access/decorators';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { clientInfo } from '../security/client-info';
import { RateLimit } from '../security/rate-limit';
import { SellerService } from './seller.service';

/** Candidature vendeur : ouverte à tout utilisateur connecté (inscription libre, validation obligatoire). */
@ApiTags('Vendeur — candidature')
@ApiBearerAuth()
@Controller('seller/application')
export class SellerApplicationController {
  constructor(private readonly sellers: SellerService) {}

  private async view(userId: bigint) {
    const s = await this.sellers.ofUser(userId);
    if (!s) throw new NotFoundException({ code: 'NO_APPLICATION', message: 'Aucune candidature vendeur' });
    const required = await this.sellers.requiredDocuments(s.type);
    const addr = s.store?.pickupAddress;
    return {
      id: s.publicId, status: s.status, statusReason: s.statusReason, type: s.type, legalName: s.legalName, tradeName: s.tradeName, rccm: s.rccm, taxId: s.taxId,
      submittedAt: s.submittedAt?.toISOString() ?? null, approvedAt: s.approvedAt?.toISOString() ?? null,
      store: s.store ? { id: s.store.publicId, name: s.store.name, slug: s.store.slug, description: s.store.description, email: s.store.email, phone: s.store.phoneE164, status: s.store.status } : null,
      pickup: addr ? { locationId: addr.deliveryLocationId.toString(), locationName: addr.deliveryLocation.name, street: addr.street, landmark: addr.landmark, recipientName: addr.recipientName, phone: addr.phoneE164 } : null,
      requiredDocuments: required,
      documents: s.documents.map((d) => this.sellers.documentView(d)),
      history: s.validationHistory.map((h) => ({ from: h.fromStatus, to: h.toStatus, reason: h.reason, at: h.createdAt.toISOString() })),
    };
  }

  @Get()
  @ApiOperation({ operationId: 'sellerApplicationGet', summary: 'Ma candidature vendeur (statut, pièces, historique)' })
  get(@CurrentUser() u: AuthUser) {
    return this.view(u.userId);
  }

  @Put()
  @ApiOperation({ operationId: 'sellerApplicationUpsert', summary: 'Créer ou compléter ma candidature' })
  @ApiZodBody(sellerApplicationSchema)
  async upsert(@CurrentUser() u: AuthUser, @ZBody(sellerApplicationSchema) body: z.output<typeof sellerApplicationSchema>, @Req() req: Request) {
    await this.sellers.upsertApplication(u.userId, body, clientInfo(req));
    return this.view(u.userId);
  }

  @Post('documents')
  @ApiOperation({ operationId: 'sellerDocumentRequest', summary: 'Préparer l’envoi d’une pièce (formulaire présigné, 10 Mo, PDF/JPEG/PNG)' })
  @ApiZodBody(documentRequestSchema)
  @RateLimit({ name: 'kyc-upload', limit: 30, windowSeconds: 3600, by: ['ip'] })
  request(@CurrentUser() u: AuthUser, @ZBody(documentRequestSchema) body: z.output<typeof documentRequestSchema>) {
    return this.sellers.requestDocumentUpload(u.userId, body.documentType);
  }

  @Post('documents/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'sellerDocumentConfirm', summary: 'Confirmer l’envoi : contrôle du type réel et antivirus' })
  confirm(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    return this.sellers.confirmDocument(u.userId, id, clientInfo(req));
  }

  @Delete('documents/:id')
  @ApiOperation({ operationId: 'sellerDocumentDelete', summary: 'Retirer une pièce (avant soumission)' })
  async remove(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string) {
    await this.sellers.deleteDocument(u.userId, id);
    return { status: 'ok' as const };
  }

  @Post('submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'sellerApplicationSubmit', summary: 'Soumettre le dossier à la validation' })
  async submit(@CurrentUser() u: AuthUser, @Req() req: Request) {
    await this.sellers.submit(u.userId, clientInfo(req));
    return this.view(u.userId);
  }
}
