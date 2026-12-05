import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ulid } from 'ulid';
import { PrismaService } from '../infra/prisma.service';
import { MediaService } from '../catalog/media.service';
import { randomToken } from '../security/crypto';

const MAX_LINES = 50;
const MAX_QTY = 99;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export type CartIssue = 'UNAVAILABLE' | 'OUT_OF_STOCK' | 'QUANTITY_REDUCED' | 'PRICE_CHANGED';

/** Une variante est vendable si le produit est publié, le vendeur approuvé et la boutique ouverte. */
export const sellableVariant = {
  isActive: true, deletedAt: null,
  product: { status: 'PUBLISHED' as const, deletedAt: null, seller: { status: 'APPROVED' as const }, store: { status: 'ACTIVE' as const } },
};

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService, private readonly media: MediaService) {}

  /** Panier de l'utilisateur, ou panier invité identifié par un jeton opaque (stocké haché). */
  async resolve(userId: bigint | null, guestToken: string | undefined, create: boolean): Promise<{ id: bigint; newToken?: string } | null> {
    if (userId) {
      const c = await this.prisma.client.cart.findFirst({ where: { userId, status: 'ACTIVE' }, orderBy: { id: 'desc' } });
      if (c) return { id: c.id };
      if (!create) return null;
      return { id: (await this.prisma.client.cart.create({ data: { publicId: ulid(), userId } })).id };
    }
    if (guestToken) {
      const c = await this.prisma.client.cart.findUnique({ where: { guestToken: hashToken(guestToken) } });
      if (c && c.status === 'ACTIVE' && !c.userId) return { id: c.id };
    }
    if (!create) return null;
    const token = randomToken();
    const c = await this.prisma.client.cart.create({ data: { publicId: ulid(), guestToken: hashToken(token) } });
    return { id: c.id, newToken: token };
  }

  private async available(variantId: bigint) {
    const inv = await this.prisma.client.inventory.findMany({ where: { variantId } });
    return inv.reduce((s, i) => s + i.onHand - i.reserved, 0);
  }

  async add(cartId: bigint, variantPublicId: string, quantity: number) {
    const v = await this.prisma.client.productVariant.findFirst({ where: { publicId: variantPublicId, ...sellableVariant } });
    if (!v) throw new NotFoundException({ code: 'VARIANT_UNAVAILABLE', message: 'Produit indisponible' });
    const existing = await this.prisma.client.cartItem.findUnique({ where: { cartId_variantId: { cartId, variantId: v.id } } });
    if (!existing && (await this.prisma.client.cartItem.count({ where: { cartId } })) >= MAX_LINES) throw new ConflictException({ code: 'CART_FULL', message: `${MAX_LINES} articles différents maximum` });
    const wanted = (existing?.quantity ?? 0) + quantity;
    const avail = await this.available(v.id);
    if (avail <= 0) throw new ConflictException({ code: 'OUT_OF_STOCK', message: 'Produit en rupture de stock' });
    if (wanted > Math.min(avail, MAX_QTY)) throw new ConflictException({ code: 'QUANTITY_UNAVAILABLE', message: `Quantité disponible : ${Math.min(avail, MAX_QTY)}`, details: { available: Math.min(avail, MAX_QTY) } });
    await this.prisma.client.cartItem.upsert({
      where: { cartId_variantId: { cartId, variantId: v.id } },
      update: { quantity: wanted, addedPrice: v.price },
      create: { cartId, variantId: v.id, quantity: wanted, addedPrice: v.price },
    });
  }

  async setQuantity(cartId: bigint, variantPublicId: string, quantity: number) {
    const item = await this.prisma.client.cartItem.findFirst({ where: { cartId, variant: { publicId: variantPublicId } } });
    if (!item) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Article absent du panier' });
    const avail = await this.available(item.variantId);
    if (quantity > Math.min(avail, MAX_QTY)) throw new ConflictException({ code: 'QUANTITY_UNAVAILABLE', message: `Quantité disponible : ${Math.max(0, Math.min(avail, MAX_QTY))}`, details: { available: Math.max(0, Math.min(avail, MAX_QTY)) } });
    await this.prisma.client.cartItem.update({ where: { id: item.id }, data: { quantity } });
  }

  async remove(cartId: bigint, variantPublicId: string) {
    await this.prisma.client.cartItem.deleteMany({ where: { cartId, variant: { publicId: variantPublicId } } });
  }

  /** À la connexion : le panier invité est fusionné dans celui du compte (quantités additionnées, bornées au stock). */
  async merge(userId: bigint, guestToken: string) {
    const guest = await this.prisma.client.cart.findUnique({ where: { guestToken: hashToken(guestToken) }, include: { items: true } });
    if (!guest || guest.status !== 'ACTIVE' || guest.userId) return { merged: 0 };
    const target = (await this.resolve(userId, undefined, true))!;
    let merged = 0;
    for (const it of guest.items) {
      const avail = Math.min(await this.available(it.variantId), MAX_QTY);
      if (avail <= 0) continue;
      const cur = await this.prisma.client.cartItem.findUnique({ where: { cartId_variantId: { cartId: target.id, variantId: it.variantId } } });
      const qty = Math.min((cur?.quantity ?? 0) + it.quantity, avail);
      await this.prisma.client.cartItem.upsert({
        where: { cartId_variantId: { cartId: target.id, variantId: it.variantId } }, update: { quantity: qty }, create: { cartId: target.id, variantId: it.variantId, quantity: qty, addedPrice: it.addedPrice },
      });
      merged++;
    }
    await this.prisma.client.cart.update({ where: { id: guest.id }, data: { status: 'CONVERTED' } });
    return { merged };
  }

  /** Vue du panier : prix ACTUELS, disponibilité et anomalies signalées ligne par ligne, regroupement par boutique. */
  async view(cartId: bigint | null) {
    if (!cartId) return { lines: [], groups: [], itemsCount: 0, subtotal: '0', hasIssues: false };
    const items = await this.prisma.client.cartItem.findMany({
      where: { cartId }, orderBy: { createdAt: 'asc' },
      include: { variant: { include: { inventory: true, product: { include: { store: true, seller: true, images: { take: 1, orderBy: { position: 'asc' } } } } } } },
    });
    const lines = items.map((it) => {
      const v = it.variant;
      const p = v.product;
      const sellable = v.isActive && !v.deletedAt && p.status === 'PUBLISHED' && !p.deletedAt && p.seller.status === 'APPROVED' && p.store.status === 'ACTIVE';
      const avail = Math.max(0, v.inventory.reduce((s, i) => s + i.onHand - i.reserved, 0));
      const issues: CartIssue[] = [];
      if (!sellable) issues.push('UNAVAILABLE');
      else if (avail === 0) issues.push('OUT_OF_STOCK');
      else if (it.quantity > avail) issues.push('QUANTITY_REDUCED');
      if (!v.price.equals(it.addedPrice)) issues.push('PRICE_CHANGED');
      const qty = sellable ? Math.min(it.quantity, avail) : 0;
      return {
        variantId: v.publicId, productId: p.publicId, title: p.title, slug: p.slug, options: v.optionValues, sku: v.sku, imageUrl: this.media.url(p.images[0]?.s3Key),
        store: { name: p.store.name, slug: p.store.slug, sellerId: p.seller.publicId }, unitPrice: v.price.toFixed(0), previousPrice: v.price.equals(it.addedPrice) ? null : it.addedPrice.toFixed(0),
        quantity: it.quantity, purchasableQuantity: qty, maxQuantity: Math.min(avail, MAX_QTY), lineTotal: (BigInt(v.price.toFixed(0)) * BigInt(qty)).toString(), issues,
      };
    });
    const groups = [...new Map(lines.map((l) => [l.store.sellerId, l.store])).values()].map((store) => ({ store, lines: lines.filter((l) => l.store.sellerId === store.sellerId) }));
    return {
      lines, groups, itemsCount: lines.reduce((s, l) => s + l.purchasableQuantity, 0),
      subtotal: lines.reduce((s, l) => s + BigInt(l.lineTotal), 0n).toString(), hasIssues: lines.some((l) => l.issues.some((i) => i !== 'PRICE_CHANGED')),
    };
  }

  assertNotEmpty(lines: { purchasableQuantity: number }[]) {
    if (!lines.some((l) => l.purchasableQuantity > 0)) throw new UnprocessableEntityException({ code: 'CART_EMPTY', message: 'Votre panier est vide' });
  }
}
