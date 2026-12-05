/**
 * Jeu de données des parcours d'achat (environnements de test uniquement, jamais en production) :
 * une boutique approuvée, deux produits publiés avec stock, une règle de commission, une grille de livraison Z1
 * et un client vérifié. Idempotent : les identifiants sont fixes et le stock est remis à niveau à chaque exécution.
 */
import { hash } from '@node-rs/argon2';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { MeiliClient, ProductIndexer } from '@yianen/search';
import Redis from 'ioredis';
import { ulid } from 'ulid';

export const E2E = {
  /** Un client par projet Playwright (desktop / mobile) : les parcours s'exécutent en parallèle sans se gêner. */
  customers: {
    desktop: { phone: '+2250500000101', localPhone: '0500000101', password: 'Abidjan2026!', firstName: 'Aya' },
    mobile: { phone: '+2250500000103', localPhone: '0500000103', password: 'Abidjan2026!', firstName: 'Awa' },
  },
  lamp: { slug: 'lampe-de-chevet-e2e', title: 'Lampe de chevet E2E' },
  shirt: { slug: 't-shirt-coton-e2e', title: 'T-shirt coton E2E' },
  store: { slug: 'boutique-e2e', name: 'Boutique E2E' },
  category: { slug: 'maison-e2e', name: 'Maison E2E' },
  /** Espace vendeur (titulaire de la Boutique E2E) et candidat sans boutique. */
  seller: { phone: '+2250500000102', localPhone: '0500000102', password: 'Abidjan2026!' },
  candidate: { phone: '+2250500000105', localPhone: '0500000105', password: 'Abidjan2026!', firstName: 'Kouadio' },
  /** Back-office : deux super-administrateurs (double validation) et un livreur. */
  admins: [
    { email: 'admin1.e2e@yianen.test', password: 'Abidjan2026!Bo', firstName: 'Adjoua' },
    { email: 'admin2.e2e@yianen.test', password: 'Abidjan2026!Bo', firstName: 'Yao' },
  ],
  courier: { phone: '+2250500000104', password: 'Abidjan2026!', firstName: 'Ibrahim' },
  /** Client des parcours back-office (commande traitée par le vendeur puis la logistique). */
  buyer: { phone: '+2250500000106', password: 'Abidjan2026!', firstName: 'Fatou' },
  hub: { code: 'HUB-E2E', name: 'Hub E2E Treichville' },
};

async function staff(prisma: PrismaClient, email: string, firstName: string, password: string) {
  const passwordHash = await hash(password);
  const existing = await prisma.user.findUnique({ where: { email } });
  const u = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null, status: 'ACTIVE' } })
    : await prisma.user.create({ data: { publicId: ulid(), email, emailVerifiedAt: new Date(), firstName, lastName: 'E2E', passwordHash } });
  return u;
}

async function grant(prisma: PrismaClient, userId: bigint, roleCode: string, sellerId: bigint | null = null) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  if (!(await prisma.userRole.findFirst({ where: { userId, roleId: role.id, sellerId } }))) await prisma.userRole.create({ data: { userId, roleId: role.id, sellerId } });
}

async function user(prisma: PrismaClient, phone: string, firstName: string, password: string) {
  const existing = await prisma.user.findUnique({ where: { phoneE164: phone } });
  const passwordHash = await hash(password);
  if (existing) return prisma.user.update({ where: { id: existing.id }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null, status: 'ACTIVE' } });
  return prisma.user.create({ data: { publicId: ulid(), phoneE164: phone, phoneVerifiedAt: new Date(), firstName, lastName: 'Test', passwordHash } });
}

async function setting(prisma: PrismaClient, key: string, value: unknown, onlyIfNull = true) {
  const s = await prisma.businessSetting.findUnique({ where: { key } });
  if (s && (!onlyIfNull || s.value === null)) await prisma.businessSetting.update({ where: { key }, data: { value: value as never } });
}

export default async function seedStorefront() {
  if (process.env.APP_ENV === 'PRODUCTION') throw new Error('Jeu de données de test interdit en production');
  const prisma = createPrismaClient(process.env.DATABASE_URL ?? 'mysql://yianen_migrator:devpass@127.0.0.1:3306/yianen');
  try {
    const now = new Date();
    const yop = await prisma.deliveryLocation.findFirstOrThrow({ where: { name: 'Yopougon' } });
    const z1 = await prisma.deliveryZone.findUniqueOrThrow({ where: { code: 'Z1' } });
    const sellerUser = await user(prisma, '+2250500000102', 'Mariam', 'Abidjan2026!');
    for (const c of [...Object.values(E2E.customers), E2E.buyer]) {
      const customer = await user(prisma, c.phone, c.firstName, c.password);
      // Carnet d'adresses vidé à chaque exécution (20 adresses maximum par client)
      await prisma.address.updateMany({ where: { userId: customer.id, deletedAt: null }, data: { deletedAt: now, isDefault: false } });
    }

    let cat = await prisma.category.findUnique({ where: { slug: E2E.category.slug } });
    if (!cat) {
      cat = await prisma.category.create({ data: { slug: E2E.category.slug, name: E2E.category.name, path: '/' } });
      cat = await prisma.category.update({ where: { id: cat.id }, data: { path: `/${cat.id}/` } });
    }
    let seller = await prisma.seller.findUnique({ where: { userId: sellerUser.id } });
    seller ??= await prisma.seller.create({ data: { publicId: ulid(), userId: sellerUser.id, type: 'INDIVIDUAL', legalName: 'Koné Mariam', status: 'APPROVED', approvedAt: now } });
    let store = await prisma.store.findUnique({ where: { slug: E2E.store.slug } });
    if (!store) {
      const pickup = await prisma.address.create({ data: { publicId: ulid(), userId: sellerUser.id, label: 'Adresse de collecte', recipientName: 'Mariam', phoneE164: '+2250500000102', deliveryLocationId: yop.id, street: 'Siporex, rue 12' } });
      store = await prisma.store.create({ data: { publicId: ulid(), sellerId: seller.id, slug: E2E.store.slug, name: E2E.store.name, description: 'Boutique de démonstration des tests automatisés.', status: 'ACTIVE', pickupAddressId: pickup.id } });
    }
    await grant(prisma, sellerUser.id, 'SELLER_OWNER', seller.id);
    await user(prisma, E2E.candidate.phone, E2E.candidate.firstName, E2E.candidate.password);
    for (const a of E2E.admins) await grant(prisma, (await staff(prisma, a.email, a.firstName, a.password)).id, 'SUPER_ADMIN');
    const courier = await user(prisma, E2E.courier.phone, E2E.courier.firstName, E2E.courier.password);
    await grant(prisma, courier.id, 'COURIER');
    const agent = await prisma.deliveryAgent.findUnique({ where: { userId: courier.id } });
    if (agent) await prisma.deliveryAgent.update({ where: { id: agent.id }, data: { status: 'ACTIVE' } });
    else await prisma.deliveryAgent.create({ data: { userId: courier.id, type: 'FREELANCE', vehicle: 'Moto', zoneIds: ['Z1'], status: 'ACTIVE' } });
    const treichville = await prisma.deliveryLocation.findFirstOrThrow({ where: { name: 'Treichville' } });
    if (!(await prisma.warehouse.findUnique({ where: { code: E2E.hub.code } }))) {
      await prisma.warehouse.create({ data: { code: E2E.hub.code, name: E2E.hub.name, type: 'YIANEN_HUB', locationId: treichville.id, address: 'Zone portuaire, entrepôt E2E' } });
    }
    const wh = await prisma.warehouse.findUniqueOrThrow({ where: { code: 'SELLERS' } });

    const upsertProduct = async (def: { slug: string; title: string }, variants: { sku: string; price: string; options?: Record<string, string> }[]) => {
      let p = await prisma.product.findFirst({ where: { storeId: store!.id, slug: def.slug } });
      p ??= await prisma.product.create({ data: {
        publicId: ulid(), sellerId: seller!.id, storeId: store!.id, categoryId: cat!.id, slug: def.slug, title: def.title,
        description: `<p>${def.title} : article de démonstration utilisé par les tests de parcours d’achat.</p>`, status: 'PUBLISHED', publishedAt: now,
      } });
      for (const v of variants) {
        let pv = await prisma.productVariant.findFirst({ where: { sellerId: seller!.id, sku: v.sku } });
        pv ??= await prisma.productVariant.create({ data: { publicId: ulid(), productId: p.id, sellerId: seller!.id, sku: v.sku, price: v.price, optionValues: v.options ?? undefined, weightKg: '0.6', lengthCm: 30, widthCm: 25, heightCm: 4 } });
        await prisma.productVariant.update({ where: { id: pv.id }, data: { price: v.price, isActive: true } });
        const inv = await prisma.inventory.findUnique({ where: { variantId_warehouseId: { variantId: pv.id, warehouseId: wh.id } } });
        // Stock remis à niveau (les réservations en cours sont conservées)
        if (inv) await prisma.inventory.update({ where: { id: inv.id }, data: { onHand: inv.reserved + 500 } });
        else await prisma.inventory.create({ data: { variantId: pv.id, warehouseId: wh.id, onHand: 500 } });
      }
      return p;
    };
    const lamp = await upsertProduct(E2E.lamp, [{ sku: 'E2E-LAMP', price: '9000' }]);
    const shirt = await upsertProduct(E2E.shirt, [{ sku: 'E2E-TS-M', price: '6000', options: { taille: 'M' } }, { sku: 'E2E-TS-L', price: '6000', options: { taille: 'L' } }]);

    if (!(await prisma.commissionRule.findFirst({ where: { ruleType: 'CATEGORY', categoryId: cat.id, status: 'ACTIVE' } }))) {
      await prisma.commissionRule.create({ data: { publicId: ulid(), ruleType: 'CATEGORY', categoryId: cat.id, ratePercent: '10', validFrom: new Date(now.getTime() - 60_000), status: 'ACTIVE', createdBy: sellerUser.id, note: 'Tests de parcours' } });
    }
    const card = await prisma.deliveryRateCard.findFirst({ where: { zoneId: z1.id, kind: 'CUSTOMER_PRICE', status: 'ACTIVE', validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] } });
    if (!card) {
      await prisma.deliveryRateCard.create({ data: {
        publicId: ulid(), zoneId: z1.id, name: 'Abidjan (tests)', kind: 'CUSTOMER_PRICE', validFrom: new Date(now.getTime() - 60_000), status: 'ACTIVE', createdBy: sellerUser.id,
        weightRanges: { create: [{ minKg: '0', maxKg: '5', basePrice: '1500', pricePerExtraKg: '0' }, { minKg: '5', maxKg: null, basePrice: '3000', pricePerExtraKg: '400' }] },
      } });
    }
    await setting(prisma, 'logistics.volumetric_divisor', 5000);
    await setting(prisma, 'cod.enabled', true, false);
    const zones = (await prisma.businessSetting.findUnique({ where: { key: 'cod.allowed_zones' } }))?.value as string[] | null;
    if (!zones?.includes('Z1')) await setting(prisma, 'cod.allowed_zones', [...(zones ?? []), 'Z1'], false);
    await setting(prisma, 'cod.max_order_amount', '500000');
    await setting(prisma, 'checkout.reservation_ttl_minutes', 30);
    await setting(prisma, 'seller.accept_deadline_hours', 24);
    await setting(prisma, 'logistics.weight_rounding_step_kg', '0.5');
    await setting(prisma, 'logistics.consolidation_enabled', true);
    await setting(prisma, 'logistics.max_delivery_attempts', 2);

    const meili = new MeiliClient(process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700', process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min');
    const index = process.env.MEILISEARCH_PRODUCTS_INDEX ?? 'products';
    await meili.ensureProductsIndex(index); // filtres, tris et attributs de recherche (comme le worker)
    const indexer = new ProductIndexer(prisma, meili, index);
    for (const p of [lamp, shirt]) await indexer.syncProduct(p.publicId, true);
    // Compteurs de limitation de débit remis à zéro : les parcours rejouent inscription et connexion à chaque exécution
    const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
    const keys = await redis.keys('yianen:rl:*');
    if (keys.length) await redis.del(...keys);
    redis.disconnect();
  } finally {
    await prisma.$disconnect();
  }
}
