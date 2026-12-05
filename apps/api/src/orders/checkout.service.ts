import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { confirmOrder, emit, history } from '@yianen/commerce';
import { Prisma } from '@yianen/database';
import {
  allocateProRata, commissionableBase, computeCommission, couponDiscount, dec, DomainError, orderTotal, resolveCommissionRule, sum, toDb,
  type CommissionRule, type Dec,
} from '@yianen/domain';
import { checkoutPreviewSchema, checkoutSchema } from '@yianen/validation';
import { createHash } from 'node:crypto';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../infra/prisma.service';
import { DeliveryQuoteService, type DeliveryQuoteResult } from '../logistics/delivery-quote.service';
import { SettingsService } from '../platform/settings.service';
import { CartService } from './cart.service';

type PreviewInput = z.output<typeof checkoutPreviewSchema>;
type CheckoutInput = z.output<typeof checkoutSchema>;

const PICKUP_LABEL = 'Adresse de collecte';
const domainToHttp = (e: DomainError) => {
  if (e.code === 'COMMISSION_NOT_CONFIGURED' || e.code === 'COMMISSION_RULE_OVERLAP') return new ServiceUnavailableException({ code: e.code, message: 'Commande momentanément impossible : configuration des commissions incomplète' });
  return new UnprocessableEntityException({ code: e.code, message: e.message });
};

interface PlanLine {
  variantId: bigint; variantPublicId: string; productId: bigint; sellerId: bigint; sellerPublicId: string; storeName: string; categoryId: bigint; categoryPath: bigint[];
  sku: string; title: string; options: Prisma.JsonValue; unitPrice: Dec; quantity: number; gross: Dec; platformDiscount: Dec; lineTotal: Dec;
  weightKg: string; dims: { lengthCm: string; widthCm: string; heightCm: string }; fragile: boolean; oversize: boolean;
}

/**
 * Checkout multivendeur : tout est recalculé côté serveur (prix, stock, livraison, remise, commissions).
 * La commande est créée en une transaction : commande + sous-commandes par vendeur + instantanés + réservations atomiques.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService, private readonly cart: CartService, private readonly quotes: DeliveryQuoteService,
    private readonly settings: SettingsService, private readonly idem: IdempotencyService,
  ) {}

  private async plan(userId: bigint, input: PreviewInput, now: Date) {
    const cart = await this.cart.resolve(userId, undefined, false);
    const view = await this.cart.view(cart?.id ?? null);
    this.cart.assertNotEmpty(view.lines);
    if (view.hasIssues) throw new ConflictException({ code: 'CART_HAS_ISSUES', message: 'Certains articles de votre panier ont changé : vérifiez votre panier', details: view.lines.filter((l) => l.issues.length).map((l) => ({ variantId: l.variantId, issues: l.issues })) });

    const address = await this.prisma.client.address.findFirst({ where: { publicId: input.addressId, userId, deletedAt: null, OR: [{ label: null }, { label: { not: PICKUP_LABEL } }] }, include: { deliveryLocation: { include: { zone: true } } } });
    if (!address) throw new NotFoundException({ code: 'ADDRESS_NOT_FOUND', message: 'Adresse introuvable' });

    const items = await this.prisma.client.cartItem.findMany({
      where: { cartId: cart!.id }, orderBy: { variantId: 'asc' },
      include: { variant: { include: { product: { include: { category: true, store: true, seller: true } } } } },
    });
    const lines: PlanLine[] = items.map((it) => {
      const v = it.variant;
      const p = v.product;
      const unit = dec(v.price.toFixed(0));
      return {
        variantId: v.id, variantPublicId: v.publicId, productId: p.id, sellerId: p.sellerId, sellerPublicId: p.seller.publicId, storeName: p.store.name, categoryId: p.categoryId,
        categoryPath: p.category.path.split('/').filter(Boolean).map((x) => BigInt(x)).reverse(),
        sku: v.sku, title: p.title, options: v.optionValues, unitPrice: unit, quantity: it.quantity, gross: unit.times(it.quantity), platformDiscount: dec(0), lineTotal: unit.times(it.quantity),
        weightKg: v.weightKg.toString(), dims: { lengthCm: v.lengthCm.toString(), widthCm: v.widthCm.toString(), heightCm: v.heightCm.toString() }, fragile: v.isFragile, oversize: v.isOversize,
      };
    });
    const merchandise = sum(lines.map((l) => l.gross));

    // Coupon (financé par YIANEN) : réparti au prorata des lignes, sans réduire la base commissionnable du vendeur
    let coupon: { id: bigint; code: string; perUserLimit: number } | null = null;
    let discount = dec(0);
    if (input.couponCode) {
      const c = await this.prisma.client.coupon.findUnique({ where: { code: input.couponCode } });
      if (!c || c.status !== 'ACTIVE' || c.startsAt > now || c.endsAt <= now) throw new UnprocessableEntityException({ code: 'COUPON_INVALID', message: 'Code promo invalide ou expiré' });
      if (c.usageLimit !== null && c.usedCount >= c.usageLimit) throw new UnprocessableEntityException({ code: 'COUPON_EXHAUSTED', message: 'Ce code promo n’est plus disponible' });
      if ((await this.prisma.client.couponRedemption.count({ where: { couponId: c.id, userId } })) >= c.perUserLimit) throw new UnprocessableEntityException({ code: 'COUPON_ALREADY_USED', message: 'Vous avez déjà utilisé ce code promo' });
      try {
        discount = couponDiscount({ type: c.type, value: c.value.toString(), minOrderAmount: c.minOrderAmount?.toString() ?? null, maxDiscount: c.maxDiscount?.toString() ?? null }, merchandise);
      } catch (e) {
        if (e instanceof DomainError) throw domainToHttp(e);
        throw e;
      }
      allocateProRata(discount, lines.map((l) => l.gross)).forEach((share, i) => { lines[i]!.platformDiscount = share; lines[i]!.lineTotal = lines[i]!.gross.minus(share); });
      coupon = { id: c.id, code: c.code, perUserLimit: c.perUserLimit };
    }

    const quote = await this.quotes.quote(address.deliveryLocationId, lines.map((l) => ({ sellerId: l.sellerPublicId, quantity: l.quantity, weightKg: l.weightKg, dims: l.dims, fragile: l.fragile, oversize: l.oversize })), now);
    const deliveryFee = quote.total;
    const total = orderTotal(merchandise, discount, deliveryFee);

    const cod = await this.codAvailability(address.deliveryLocation.codAllowed, address.deliveryLocation.zone.code, total);
    if (input.paymentMethod === 'CASH_ON_DELIVERY' && !cod.available) throw new UnprocessableEntityException({ code: 'COD_UNAVAILABLE', message: cod.reason ?? 'Paiement à la livraison indisponible' });

    return { cartId: cart!.id, address, lines, merchandise, discount, coupon, quote, deliveryFee, total, cod };
  }

  /** Paiement à la livraison : uniquement s'il est activé, autorisé pour la zone et la commune, et sous le plafond paramétré. */
  private async codAvailability(locationAllowed: boolean, zoneCode: string, total: Dec): Promise<{ available: boolean; reason: string | null }> {
    if (!(await this.settings.get<boolean>('cod.enabled'))) return { available: false, reason: 'Paiement à la livraison non proposé actuellement' };
    const zones = (await this.settings.get<string[]>('cod.allowed_zones')) ?? [];
    if (!zones.includes(zoneCode) || !locationAllowed) return { available: false, reason: 'Paiement à la livraison non disponible pour cette adresse' };
    const max = await this.settings.get<string | number>('cod.max_order_amount');
    if (max === null || max === undefined) return { available: false, reason: 'Paiement à la livraison non configuré' };
    if (total.gt(dec(max))) return { available: false, reason: `Paiement à la livraison limité à ${dec(max).toFixed(0)} FCFA` };
    return { available: true, reason: null };
  }

  private async commissionRules(lines: PlanLine[], now: Date): Promise<CommissionRule[]> {
    const categories = [...new Set(lines.flatMap((l) => l.categoryPath))];
    const rows = await this.prisma.client.commissionRule.findMany({
      where: {
        status: 'ACTIVE', validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }],
        AND: [{ OR: [
          { ruleType: 'PRODUCT', productId: { in: lines.map((l) => l.productId) } },
          { ruleType: 'SELLER_CATEGORY', sellerId: { in: lines.map((l) => l.sellerId) }, categoryId: { in: categories } },
          { ruleType: 'CATEGORY', categoryId: { in: categories } },
          { ruleType: 'DEFAULT' },
        ] }],
      },
    });
    return rows.map((r) => ({
      id: r.id.toString(), ruleType: r.ruleType, productId: r.productId?.toString() ?? null, sellerId: r.sellerId?.toString() ?? null, categoryId: r.categoryId?.toString() ?? null,
      ratePercent: r.ratePercent.toString(), validFrom: r.validFrom, validTo: r.validTo, status: r.status, version: r.version,
    }));
  }

  private presentQuote(q: DeliveryQuoteResult) {
    return { zone: q.zoneCode, parcels: q.parcels.length, sellersCount: q.sellersCount, billableKg: q.totalBillableKg.toString(), lines: q.lines.map((l) => ({ code: l.code, label: l.label, amount: l.amount.toFixed(0) })), total: q.total.toFixed(0) };
  }

  async preview(userId: bigint, input: PreviewInput) {
    const now = new Date();
    const p = await this.plan(userId, input, now);
    const rules = await this.commissionRules(p.lines, now);
    try {
      for (const l of p.lines) resolveCommissionRule(rules, { productId: l.productId.toString(), sellerId: l.sellerId.toString(), categoryPath: l.categoryPath.map(String), at: now });
    } catch (e) {
      if (e instanceof DomainError) throw domainToHttp(e);
      throw e;
    }
    return {
      groups: [...new Set(p.lines.map((l) => l.sellerPublicId))].map((sid) => {
        const ls = p.lines.filter((l) => l.sellerPublicId === sid);
        return { store: ls[0]!.storeName, lines: ls.map((l) => ({ variantId: l.variantPublicId, title: l.title, quantity: l.quantity, unitPrice: l.unitPrice.toFixed(0), lineTotal: l.gross.toFixed(0) })), subtotal: sum(ls.map((l) => l.gross)).toFixed(0) };
      }),
      itemsSubtotal: p.merchandise.toFixed(0), discount: p.discount.toFixed(0), coupon: p.coupon?.code ?? null,
      delivery: this.presentQuote(p.quote), total: p.total.toFixed(0), currency: 'XOF',
      paymentMethods: { cashOnDelivery: p.cod },
    };
  }

  async checkout(userId: bigint, input: CheckoutInput, idempotencyKey: string | undefined) {
    return this.idem.run(idempotencyKey, userId, 'POST /v1/me/checkout', input, () => this.place(userId, input, idempotencyKey!));
  }

  private async place(userId: bigint, input: CheckoutInput, idempotencyKey: string) {
    const now = new Date();
    const p = await this.plan(userId, input, now);
    if (!dec(input.expectedTotal).equals(p.total)) {
      throw new ConflictException({ code: 'PRICE_CHANGED', message: 'Le montant de votre commande a changé : vérifiez le nouveau total', details: { expectedTotal: input.expectedTotal, total: p.total.toFixed(0) } });
    }
    const rules = await this.commissionRules(p.lines, now);
    const commissions = p.lines.map((l) => {
      try {
        const rule = resolveCommissionRule(rules, { productId: l.productId.toString(), sellerId: l.sellerId.toString(), categoryPath: l.categoryPath.map(String), at: now });
        // Remise YIANEN : ne réduit pas la base du vendeur (décision n°4)
        return { rule, result: computeCommission(commissionableBase({ unitPrice: l.unitPrice, quantity: l.quantity, sellerDiscount: 0, platformDiscount: l.platformDiscount, platformDiscountReducesBase: false }), rule.ratePercent) };
      } catch (e) {
        if (e instanceof DomainError) throw domainToHttp(e);
        throw e;
      }
    });
    const ttl = await this.settings.require<number>('checkout.reservation_ttl_minutes');
    const quoteTtl = (await this.settings.get<number>('checkout.quote_ttl_minutes')) ?? ttl;
    const acceptHours = await this.settings.get<number>('seller.accept_deadline_hours');
    const isCod = input.paymentMethod === 'CASH_ON_DELIVERY';
    const expiresAt = new Date(now.getTime() + ttl * 60_000);
    const sellers = [...new Set(p.lines.map((l) => l.sellerId))];

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // Sérialise les commandes d'un même client (limite d'utilisation des coupons par client)
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;

        const quote = await tx.deliveryQuote.create({
          data: {
            publicId: ulid(), cartId: p.cartId, destinationLocationId: p.address.deliveryLocationId, zoneId: p.quote.zoneId, rateCardId: p.quote.rateCardId, costRateCardId: p.quote.costRateCardId,
            volumetricDivisor: p.quote.volumetricDivisor, totalBillableKg: p.quote.totalBillableKg.toFixed(3), parcelsCount: p.quote.parcels.length, sellersCount: p.quote.sellersCount,
            customerFee: toDb(p.deliveryFee), estimatedCost: p.quote.estimatedCost, expiresAt: new Date(now.getTime() + quoteTtl * 60_000),
            items: { create: p.quote.lines.map((l) => ({ lineType: l.lineType, code: l.code, label: l.label, amount: toDb(l.amount) })) },
          },
        });
        const a = p.address;
        const order = await tx.order.create({
          data: {
            publicId: ulid(), orderNumber: `TMP-${ulid()}`, userId, status: 'PENDING_PAYMENT', itemsSubtotal: toDb(p.merchandise), discountTotal: toDb(p.discount), deliveryFeeTotal: toDb(p.deliveryFee), grandTotal: toDb(p.total),
            paymentMethod: input.paymentMethod,
            shippingAddressSnapshot: { recipientName: a.recipientName, phone: a.phoneE164, location: a.deliveryLocation.name, zone: a.deliveryLocation.zone.code, street: a.street, landmark: a.landmark, latitude: a.latitude?.toString() ?? null, longitude: a.longitude?.toString() ?? null },
            destinationLocationId: a.deliveryLocationId, deliveryQuoteId: quote.id, couponId: p.coupon?.id ?? null,
            idempotencyKey: createHash('sha256').update(`${userId}:${idempotencyKey}`).digest('hex'), placedAt: now, expiresAt,
          },
        });
        const yymm = new Intl.DateTimeFormat('fr-CI', { timeZone: 'Africa/Abidjan', year: '2-digit', month: '2-digit' }).formatToParts(now);
        const orderNumber = `YN-${yymm.find((x) => x.type === 'year')!.value}${yymm.find((x) => x.type === 'month')!.value}-${order.id.toString().padStart(6, '0')}`;
        await tx.order.update({ where: { id: order.id }, data: { orderNumber } });
        await history(tx, { orderId: order.id }, null, 'PENDING_PAYMENT', 'CUSTOMER', userId);

        for (const [index, sellerId] of sellers.entries()) {
          const ls = p.lines.map((l, i) => ({ l, c: commissions[i]! })).filter(({ l }) => l.sellerId === sellerId);
          const sub = await tx.subOrder.create({
            data: {
              publicId: ulid(), subOrderNumber: `${orderNumber}-${index + 1}`, orderId: order.id, sellerId, status: 'AWAITING_PAYMENT',
              itemsSubtotal: toDb(sum(ls.map(({ l }) => l.gross))), discountTotal: toDb(sum(ls.map(({ l }) => l.platformDiscount))),
            },
          });
          await history(tx, { subOrderId: sub.id }, null, 'AWAITING_PAYMENT', 'CUSTOMER', userId);
          for (const { l, c } of ls) {
            const item = await tx.orderItem.create({
              data: {
                publicId: ulid(), subOrderId: sub.id, productId: l.productId, variantId: l.variantId, categoryId: l.categoryId, skuSnapshot: l.sku, titleSnapshot: l.title,
                optionsSnapshot: (l.options ?? Prisma.JsonNull) as Prisma.InputJsonValue, unitPrice: toDb(l.unitPrice), sellerDiscount: '0', platformDiscount: toDb(l.platformDiscount),
                quantity: l.quantity, lineTotal: toDb(l.lineTotal), weightKgSnapshot: l.weightKg, dimsSnapshot: l.dims,
              },
            });
            await tx.orderItemCommission.create({
              data: {
                orderItemId: item.id, entryType: 'INITIAL', baseAmount: toDb(c.result.baseAmount), ratePercent: c.result.ratePercent.toFixed(4), commissionAmount: toDb(c.result.commissionAmount),
                sellerNetAmount: toDb(c.result.sellerNetAmount), commissionRuleId: BigInt(c.rule.id), ruleType: c.rule.ruleType, ruleVersion: c.rule.version, calculatedAt: now,
              },
            });
            await this.reserve(tx, item.id, l, expiresAt, userId);
          }
        }

        if (p.coupon) {
          const used = await tx.$executeRaw`UPDATE coupons SET used_count = used_count + 1 WHERE id = ${p.coupon.id} AND (usage_limit IS NULL OR used_count < usage_limit)`;
          if (used !== 1) throw new UnprocessableEntityException({ code: 'COUPON_EXHAUSTED', message: 'Ce code promo n’est plus disponible' });
          if ((await tx.couponRedemption.count({ where: { couponId: p.coupon.id, userId } })) >= p.coupon.perUserLimit) throw new UnprocessableEntityException({ code: 'COUPON_ALREADY_USED', message: 'Vous avez déjà utilisé ce code promo' });
          await tx.couponRedemption.create({ data: { couponId: p.coupon.id, userId, orderId: order.id, amount: toDb(p.discount) } });
        }
        await tx.cart.update({ where: { id: p.cartId }, data: { status: 'CONVERTED' } });
        if (!isCod) for (const pid of new Set(p.lines.map((l) => l.productId))) {
          const prod = await tx.product.findUniqueOrThrow({ where: { id: pid }, select: { publicId: true } });
          await emit(tx, 'product', prod.publicId, 'product.stock_changed');
        }
        await emit(tx, 'order', order.publicId, 'order.placed', { orderNumber, paymentMethod: input.paymentMethod, total: p.total.toFixed(0) });

        if (isCod) await confirmOrder(tx, order.id, { paid: false, acceptDeadlineHours: acceptHours ?? null, actorType: 'SYSTEM', actorId: null, now });
        return {
          orderId: order.publicId, orderNumber, status: isCod ? 'PROCESSING' : 'PENDING_PAYMENT', total: p.total.toFixed(0), currency: 'XOF', paymentMethod: input.paymentMethod,
          expiresAt: isCod ? null : expiresAt.toISOString(),
          // Le paiement électronique est initié par l'API de paiement (Phase 9) : jamais considéré réussi depuis le navigateur
          nextAction: isCod ? 'NONE' : 'PAYMENT_REQUIRED',
        };
      }, { timeout: 20_000, maxWait: 10_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034') throw new ConflictException({ code: 'CHECKOUT_CONFLICT', message: 'Forte affluence : veuillez réessayer' });
      if (e instanceof Error && /Deadlock|Lock wait timeout/i.test(e.message)) throw new ConflictException({ code: 'CHECKOUT_CONFLICT', message: 'Forte affluence : veuillez réessayer' });
      throw e;
    }
  }

  /** Réservation atomique : la mise à jour conditionnelle rend la survente impossible, même avec des commandes simultanées. */
  private async reserve(tx: Prisma.TransactionClient, orderItemId: bigint, l: PlanLine, expiresAt: Date, actorId: bigint) {
    const inventories = await tx.inventory.findMany({ where: { variantId: l.variantId }, orderBy: { id: 'asc' } });
    for (const inv of inventories) {
      const ok = await tx.$executeRaw`UPDATE inventory SET reserved = reserved + ${l.quantity} WHERE id = ${inv.id} AND on_hand - reserved >= ${l.quantity}`;
      if (ok !== 1) continue;
      await tx.stockReservation.create({ data: { variantId: l.variantId, inventoryId: inv.id, orderItemId, quantity: l.quantity, status: 'ACTIVE', expiresAt } });
      await tx.stockMovement.create({ data: { inventoryId: inv.id, type: 'RESERVE', quantity: l.quantity, reason: 'Commande en attente', refType: 'order_item', refId: orderItemId, actorId } });
      return;
    }
    throw new ConflictException({ code: 'OUT_OF_STOCK', message: `Stock insuffisant pour « ${l.title} »`, details: { variantId: l.variantPublicId } });
  }
}
