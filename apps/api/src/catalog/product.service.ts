import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import {
  DomainError, nextProductStatus, productEditable, productSubmissionProblems, sellerCanSell, slugify, type ProductAction, type ProductStatus,
} from '@yianen/domain';
import { Prisma } from '@yianen/database';
import type { productInputSchema } from '@yianen/validation';
import sanitizeHtml from 'sanitize-html';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { OutboxService } from '../platform/outbox.service';
import type { ClientInfo } from '../security/client-info';
import { MediaService } from './media.service';

type ProductInput = z.output<typeof productInputSchema>;

/** Description : HTML limité à la mise en forme (aucun script, style, iframe ni attribut d'événement). */
export const sanitizeDescription = (html: string | undefined) =>
  html ? sanitizeHtml(html, { allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'h3', 'h4'], allowedAttributes: {} }).trim() || null : null;

const conflict = (e: unknown): never => {
  if (e instanceof DomainError) throw new ConflictException({ code: e.code, message: e.message });
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException({ code: 'SKU_TAKEN', message: 'Ce SKU est déjà utilisé dans votre boutique' });
  throw e;
};

const fullInclude = {
  variants: { where: { deletedAt: null }, orderBy: { id: 'asc' as const }, include: { inventory: true } },
  images: { orderBy: { position: 'asc' as const } },
  attributes: true,
  category: true,
  brand: true,
};

@Injectable()
export class ProductService {
  constructor(private readonly prisma: PrismaService, private readonly media: MediaService, private readonly outbox: OutboxService, private readonly audit: AuditService) {}

  private async sellerOrThrow(sellerId: bigint) {
    return this.prisma.client.seller.findUniqueOrThrow({ where: { id: sellerId }, include: { store: true } });
  }

  private assertCanSell(status: string) {
    if (!sellerCanSell(status as never)) throw new ForbiddenException({ code: 'SELLER_NOT_APPROVED', message: 'Votre compte vendeur doit être approuvé (et non suspendu) pour cette action' });
  }

  private async checkRefs(input: ProductInput) {
    const category = await this.prisma.client.category.findUnique({ where: { id: BigInt(input.categoryId) } });
    if (!category || !category.isActive) throw new UnprocessableEntityException({ code: 'CATEGORY_INVALID', message: 'Catégorie inconnue ou inactive' });
    if (input.brandId) {
      const brand = await this.prisma.client.brand.findUnique({ where: { id: BigInt(input.brandId) } });
      if (!brand || !brand.isActive) throw new UnprocessableEntityException({ code: 'BRAND_INVALID', message: 'Marque inconnue ou inactive' });
    }
    return category;
  }

  private async uniqueSlug(storeId: bigint, title: string, exceptId?: bigint) {
    const base = slugify(title).slice(0, 180);
    for (let i = 0; i < 100; i++) {
      const s = i === 0 ? base : `${base}-${i + 1}`;
      const clash = await this.prisma.client.product.findFirst({ where: { storeId, slug: s }, select: { id: true } });
      if (!clash || clash.id === exceptId) return s;
    }
    return `${base}-${ulid().slice(-6).toLowerCase()}`;
  }

  async get(sellerId: bigint, publicId: string) {
    const p = await this.prisma.client.product.findFirst({ where: { publicId, sellerId }, include: fullInclude });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Produit introuvable' }); // y compris s'il appartient à un autre vendeur
    return p;
  }

  async create(sellerId: bigint, input: ProductInput, actorId: bigint, client: ClientInfo) {
    const seller = await this.sellerOrThrow(sellerId);
    this.assertCanSell(seller.status);
    await this.checkRefs(input);
    for (const img of input.images) await this.media.validateImage(seller.publicId, img.key, 'PRODUCT_IMAGE');
    const warehouse = await this.prisma.client.warehouse.findUniqueOrThrow({ where: { code: 'SELLERS' } });
    const product = await this.prisma.client.$transaction(async (tx) => {
      const p = await tx.product.create({
        data: {
          publicId: ulid(), sellerId, storeId: seller.store!.id, categoryId: BigInt(input.categoryId), brandId: input.brandId ? BigInt(input.brandId) : null,
          slug: await this.uniqueSlug(seller.store!.id, input.title), title: input.title, description: sanitizeDescription(input.description),
          images: { create: input.images.map((img, i) => ({ s3Key: img.key, alt: img.alt ?? null, position: i })) },
          attributes: { create: input.attributes.map((a) => ({ attributeCode: a.code, value: a.value })) },
        },
      });
      for (const v of input.variants) {
        await tx.productVariant.create({
          data: {
            publicId: ulid(), productId: p.id, sellerId, sku: v.sku, optionValues: v.optionValues ?? Prisma.JsonNull, price: v.price, compareAtPrice: v.compareAtPrice ?? null,
            weightKg: v.weightKg, lengthCm: v.lengthCm, widthCm: v.widthCm, heightCm: v.heightCm, isFragile: v.isFragile ?? false, isOversize: v.isOversize ?? false,
            barcode: v.barcode ?? null, isActive: v.isActive, inventory: { create: { warehouseId: warehouse.id, onHand: 0 } },
          },
        });
      }
      await this.audit.log({ action: 'catalog.product_created', resourceType: 'product', resourceId: p.publicId, actorId, after: { title: input.title, variants: input.variants.length }, client }, tx);
      return p;
    }).catch(conflict);
    return this.get(sellerId, product.publicId);
  }

  /** Mise à jour. Modifier titre, description, catégorie, marque ou photos d'un produit en ligne le renvoie en modération. */
  async update(sellerId: bigint, publicId: string, input: ProductInput, actorId: bigint, client: ClientInfo) {
    const seller = await this.sellerOrThrow(sellerId);
    const current = await this.get(sellerId, publicId);
    if (!productEditable(current.status)) throw new ConflictException({ code: 'PRODUCT_LOCKED', message: current.status === 'PENDING_REVIEW' ? 'Produit en cours de modération' : 'Produit archivé' });
    const category = await this.checkRefs(input);
    const newImages = input.images.filter((i) => !current.images.some((c) => c.s3Key === i.key));
    for (const img of newImages) await this.media.validateImage(seller.publicId, img.key, 'PRODUCT_IMAGE');

    const description = sanitizeDescription(input.description);
    const sensitive = input.title !== current.title || description !== current.description || BigInt(input.categoryId) !== current.categoryId
      || (input.brandId ? BigInt(input.brandId) : null) !== current.brandId || input.images.map((i) => i.key).join('|') !== current.images.map((i) => i.s3Key).join('|');
    const reviewNeeded = sensitive && (category.requiresReviewOnEdit || current.category.requiresReviewOnEdit);
    let status: ProductStatus = current.status;
    if (reviewNeeded) status = nextProductStatus(current.status, 'EDIT_SENSITIVE');
    const warehouse = await this.prisma.client.warehouse.findUniqueOrThrow({ where: { code: 'SELLERS' } });

    await this.prisma.client.$transaction(async (tx) => {
      // Verrouillage optimiste : une modification concurrente fait échouer celle-ci
      const { count } = await tx.product.updateMany({
        where: { id: current.id, version: current.version },
        data: {
          title: input.title, description, categoryId: BigInt(input.categoryId), brandId: input.brandId ? BigInt(input.brandId) : null, status,
          slug: input.title !== current.title ? await this.uniqueSlug(current.storeId, input.title, current.id) : current.slug,
          version: { increment: 1 }, ...(status === 'PENDING_REVIEW' ? { moderationReason: null } : {}),
        },
      });
      if (count !== 1) throw new ConflictException({ code: 'CONCURRENT_UPDATE', message: 'Le produit vient d’être modifié, rechargez-le' });
      await tx.productImage.deleteMany({ where: { productId: current.id } });
      await tx.productImage.createMany({ data: input.images.map((img, i) => ({ productId: current.id, s3Key: img.key, alt: img.alt ?? null, position: i })) });
      await tx.productAttribute.deleteMany({ where: { productId: current.id } });
      await tx.productAttribute.createMany({ data: input.attributes.map((a) => ({ productId: current.id, attributeCode: a.code, value: a.value })) });
      const keep = new Set<string>();
      for (const v of input.variants) {
        const data = {
          sku: v.sku, optionValues: v.optionValues ?? Prisma.JsonNull, price: v.price, compareAtPrice: v.compareAtPrice ?? null, weightKg: v.weightKg, lengthCm: v.lengthCm,
          widthCm: v.widthCm, heightCm: v.heightCm, isFragile: v.isFragile ?? false, isOversize: v.isOversize ?? false, barcode: v.barcode ?? null, isActive: v.isActive,
        };
        const existing = v.id ? current.variants.find((x) => x.publicId === v.id) : undefined;
        if (v.id && !existing) throw new UnprocessableEntityException({ code: 'VARIANT_UNKNOWN', message: 'Variante inconnue', details: { id: v.id } });
        if (existing) { await tx.productVariant.update({ where: { id: existing.id }, data }); keep.add(existing.publicId); }
        else {
          const created = await tx.productVariant.create({ data: { publicId: ulid(), productId: current.id, sellerId, ...data, inventory: { create: { warehouseId: warehouse.id, onHand: 0 } } } });
          keep.add(created.publicId);
        }
      }
      // Variantes retirées : suppression logique (l'historique des commandes y reste rattaché)
      const removed = current.variants.filter((v) => !keep.has(v.publicId)).map((v) => v.id);
      if (removed.length) await tx.productVariant.updateMany({ where: { id: { in: removed } }, data: { deletedAt: new Date(), isActive: false } });
      if (current.status === 'PUBLISHED' || current.status === 'UNPUBLISHED') {
        await this.outbox.emit(tx, 'product', current.publicId, reviewNeeded ? 'product.resubmitted' : 'product.updated');
      }
      await this.audit.log({ action: 'catalog.product_updated', resourceType: 'product', resourceId: current.publicId, actorId,
        before: { status: current.status, title: current.title }, after: { status, title: input.title, reviewNeeded }, client }, tx);
    }).catch(conflict);
    return this.get(sellerId, publicId);
  }

  async transition(sellerId: bigint | null, publicId: string, action: ProductAction, actorId: bigint, client: ClientInfo, reason?: string) {
    const p = await this.prisma.client.product.findFirst({
      where: { publicId, ...(sellerId ? { sellerId } : {}) },
      include: { seller: true, images: true, variants: { where: { deletedAt: null } } },
    });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Produit introuvable' });
    if (['SUBMIT', 'REPUBLISH'].includes(action)) this.assertCanSell(p.seller.status);
    if (action === 'APPROVE' && !sellerCanSell(p.seller.status)) throw new ConflictException({ code: 'SELLER_NOT_APPROVED', message: 'Le vendeur n’est pas approuvé' });
    if (action === 'SUBMIT') {
      const problems = productSubmissionProblems({
        title: p.title, description: p.description, imagesCount: p.images.length,
        variants: p.variants.map((v) => ({ price: v.price.toString(), weightKg: v.weightKg.toString(), lengthCm: v.lengthCm.toString(), widthCm: v.widthCm.toString(), heightCm: v.heightCm.toString(), isActive: v.isActive })),
      });
      if (problems.length) throw new UnprocessableEntityException({ code: 'PRODUCT_INCOMPLETE', message: 'Produit incomplet', details: { problems } });
    }
    let to: ProductStatus;
    try { to = nextProductStatus(p.status, action, reason); } catch (e) { return conflict(e); }
    const event = { SUBMIT: 'product.submitted', APPROVE: 'product.published', REJECT: 'product.rejected', UNPUBLISH: 'product.unpublished', REPUBLISH: 'product.published', ARCHIVE: 'product.archived', EDIT_SENSITIVE: 'product.resubmitted' }[action];
    await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.product.updateMany({
        where: { id: p.id, status: p.status },
        data: {
          status: to, version: { increment: 1 },
          ...(action === 'APPROVE' ? { publishedAt: p.publishedAt ?? new Date(), moderationReason: null } : {}),
          ...(action === 'REJECT' ? { moderationReason: reason } : {}),
          ...(action === 'ARCHIVE' ? { deletedAt: new Date() } : {}),
        },
      });
      if (count !== 1) throw new ConflictException({ code: 'CONCURRENT_UPDATE', message: 'Le produit vient d’être modifié' });
      await this.outbox.emit(tx, 'product', p.publicId, event, { from: p.status, to, reason: reason ?? null });
      await this.audit.log({ action: `catalog.product_${action.toLowerCase()}`, resourceType: 'product', resourceId: p.publicId, actorId, before: { status: p.status }, after: { status: to, reason }, client }, tx);
    });
    return to;
  }

  /** Stock disponible chez le vendeur : jamais en dessous des quantités déjà réservées par des commandes. */
  async setStock(sellerId: bigint, variantPublicId: string, onHand: number, reason: string, actorId: bigint, client: ClientInfo) {
    const variant = await this.prisma.client.productVariant.findFirst({ where: { publicId: variantPublicId, sellerId, deletedAt: null }, include: { product: true } });
    if (!variant) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Variante introuvable' });
    const warehouse = await this.prisma.client.warehouse.findUniqueOrThrow({ where: { code: 'SELLERS' } });
    return this.prisma.client.$transaction(async (tx) => {
      const inv = await tx.inventory.upsert({ where: { variantId_warehouseId: { variantId: variant.id, warehouseId: warehouse.id } }, update: {}, create: { variantId: variant.id, warehouseId: warehouse.id } });
      const rows = await tx.$queryRaw<{ on_hand: number; reserved: number }[]>`SELECT on_hand, reserved FROM inventory WHERE id = ${inv.id} FOR UPDATE`;
      const cur = rows[0]!;
      if (onHand < cur.reserved) throw new ConflictException({ code: 'STOCK_BELOW_RESERVED', message: `${cur.reserved} unité(s) sont déjà réservées par des commandes`, details: { reserved: cur.reserved } });
      const delta = onHand - cur.on_hand;
      await tx.inventory.update({ where: { id: inv.id }, data: { onHand } });
      if (delta !== 0) {
        await tx.stockMovement.create({ data: { inventoryId: inv.id, type: 'ADJUST', quantity: delta, reason, refType: 'manual', actorId } });
        await this.outbox.emit(tx, 'product', variant.product.publicId, 'product.stock_changed', { variant: variant.publicId, onHand, delta });
        await this.audit.log({ action: 'inventory.adjusted', resourceType: 'product_variant', resourceId: variant.publicId, actorId, before: { onHand: cur.on_hand }, after: { onHand, reason }, client }, tx);
      }
      return { variantId: variant.publicId, onHand, reserved: cur.reserved, available: onHand - cur.reserved };
    });
  }

  view(p: Awaited<ReturnType<ProductService['get']>>) {
    return {
      id: p.publicId, slug: p.slug, title: p.title, description: p.description, status: p.status, moderationReason: p.moderationReason, version: p.version,
      category: { id: p.categoryId.toString(), name: p.category.name }, brand: p.brand ? { id: p.brandId!.toString(), name: p.brand.name } : null,
      images: p.images.map((i) => ({ key: i.s3Key, url: this.media.url(i.s3Key), alt: i.alt })),
      attributes: p.attributes.map((a) => ({ code: a.attributeCode, value: a.value })),
      variants: p.variants.map((v) => {
        const onHand = v.inventory.reduce((s, i) => s + i.onHand, 0);
        const reserved = v.inventory.reduce((s, i) => s + i.reserved, 0);
        return {
          id: v.publicId, sku: v.sku, optionValues: v.optionValues, price: v.price.toFixed(0), compareAtPrice: v.compareAtPrice?.toFixed(0) ?? null,
          weightKg: v.weightKg.toString(), lengthCm: v.lengthCm.toString(), widthCm: v.widthCm.toString(), heightCm: v.heightCm.toString(),
          isFragile: v.isFragile, isOversize: v.isOversize, isActive: v.isActive, stock: { onHand, reserved, available: onHand - reserved },
        };
      }),
      publishedAt: p.publishedAt?.toISOString() ?? null, updatedAt: p.updatedAt.toISOString(),
    };
  }
}
