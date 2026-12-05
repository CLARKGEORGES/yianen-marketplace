// Seed des référentiels YIANEN — idempotent (peut être relancé sans doublon).
// Usage : DATABASE_URL=... pnpm db:seed
// Super administrateur initial : créé seulement si SEED_SUPERADMIN_EMAIL et
// SEED_SUPERADMIN_PASSWORD_HASH (argon2id) ou SEED_SUPERADMIN_PASSWORD (mot de passe initial, à retirer ensuite) sont fournis.
import { Algorithm, hash as argon2Hash } from '@node-rs/argon2';
import { PrismaClient, Prisma } from '../generated/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { ulid } from 'ulid';
import { ACCOUNTS, BUSINESS_SETTINGS, LOCATIONS, LOCKED_PERMISSIONS, PERMISSIONS, ROLES, ZONES } from './reference-data';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL manquant');
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(url + (url.includes('?') ? '&' : '?') + 'allowPublicKeyRetrieval=true') });

const json = (v: unknown) => (v === null ? Prisma.JsonNull : (v as Prisma.InputJsonValue));

async function seedAccess() {
  for (const [code, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { code },
      update: { description, isLocked: LOCKED_PERMISSIONS.includes(code) },
      create: { code, description, isLocked: LOCKED_PERMISSIONS.includes(code) },
    });
  }
  const perms = await prisma.permission.findMany();
  const byCode = new Map(perms.map((p) => [p.code, p.id]));
  const platformCodes = perms.map((p) => p.code).filter((c) => !c.startsWith('seller:') && !c.startsWith('courier:'));

  for (const [code, def] of Object.entries(ROLES)) {
    const role = await prisma.role.upsert({
      where: { code },
      update: { label: def.label, scope: def.scope, isSystem: true },
      create: { code, label: def.label, scope: def.scope, isSystem: true },
    });
    const wanted = def.permissions === 'ALL_PLATFORM' ? platformCodes : def.permissions;
    for (const c of wanted) {
      const permissionId = byCode.get(c);
      if (!permissionId) throw new Error(`Permission inconnue dans le rôle ${code} : ${c}`);
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }
  console.log(`  ${perms.length} permissions, ${Object.keys(ROLES).length} rôles`);
}

async function seedLogistics() {
  const zones = new Map<string, bigint>();
  for (const z of ZONES) {
    const row = await prisma.deliveryZone.upsert({
      where: { code: z.code },
      update: {}, // ne jamais écraser une modification faite par l'administration
      create: { code: z.code, name: z.name, description: z.description },
    });
    zones.set(z.code, row.id);
  }
  const ci = await upsertLocation(null, 'REGION', 'Côte d’Ivoire', zones.get('Z3')!);
  let n = 0;
  for (const group of LOCATIONS) {
    const zoneId = zones.get(group.zone)!;
    const city = await upsertLocation(ci, 'CITY', group.city, zoneId);
    for (const name of group.communes) {
      await upsertLocation(city, 'COMMUNE', name, zoneId);
      n++;
    }
  }
  console.log(`  ${ZONES.length} zones, ${n} communes/villes`);
  // Stock détenu chez les vendeurs (avant collecte) : entrepôt logique unique
  const abidjan = await prisma.deliveryLocation.findFirstOrThrow({ where: { type: 'CITY', name: 'Abidjan' } });
  await prisma.warehouse.upsert({ where: { code: 'SELLERS' }, update: {}, create: { code: 'SELLERS', name: 'Stock chez les vendeurs', type: 'SELLER_LOCATION', locationId: abidjan.id } });
}

async function upsertLocation(parentId: bigint | null, type: 'REGION' | 'CITY' | 'COMMUNE', name: string, zoneId: bigint) {
  const existing = await prisma.deliveryLocation.findFirst({ where: { parentId, type, name } });
  if (existing) return existing.id;
  return (await prisma.deliveryLocation.create({ data: { parentId, type, name, zoneId } })).id;
}

async function seedFinance() {
  for (const a of ACCOUNTS) {
    await prisma.financialAccount.upsert({
      where: { code: a.code },
      update: { name: a.name },
      create: a,
    });
  }
  console.log(`  ${ACCOUNTS.length} comptes financiers`);
}

async function seedSettings() {
  let created = 0;
  for (const s of BUSINESS_SETTINGS) {
    const existing = await prisma.businessSetting.findUnique({ where: { key: s.key } });
    if (existing) continue; // la valeur saisie par l'administration prévaut toujours
    await prisma.businessSetting.create({ data: { key: s.key, value: json(s.value), valueType: s.valueType, description: s.description } });
    await prisma.businessSettingHistory.create({ data: { key: s.key, oldValue: Prisma.JsonNull, newValue: json(s.value), reason: 'Initialisation (seed)' } });
    created++;
  }
  const missing = await prisma.businessSetting.findMany({ where: { value: { equals: Prisma.JsonNull } }, select: { key: true } });
  console.log(`  ${created} paramètre(s) créé(s) ; ${missing.length} à renseigner par l'administration : ${missing.map((m) => m.key).join(', ')}`);
}

async function seedSuperAdmin() {
  const email = process.env.SEED_SUPERADMIN_EMAIL;
  // Hash fourni, ou mot de passe initial (hébergeur sans console) haché ici avec les paramètres de l'API ;
  // la variable est à retirer après le premier déploiement.
  const plain = process.env.SEED_SUPERADMIN_PASSWORD;
  if (plain !== undefined && plain.length < 12) throw new Error('SEED_SUPERADMIN_PASSWORD : 12 caractères minimum');
  const passwordHash = process.env.SEED_SUPERADMIN_PASSWORD_HASH
    ?? (plain ? await argon2Hash(plain, { algorithm: Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }) : undefined);
  if (!email || !passwordHash) {
    console.log('  super administrateur : ignoré (SEED_SUPERADMIN_EMAIL et SEED_SUPERADMIN_PASSWORD[_HASH] requis)');
    return;
  }
  if (!passwordHash.startsWith('$argon2id$')) throw new Error('SEED_SUPERADMIN_PASSWORD_HASH doit être un hash argon2id');
  const role = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { publicId: ulid(), email, passwordHash, emailVerifiedAt: new Date() },
  });
  const has = await prisma.userRole.findFirst({ where: { userId: user.id, roleId: role.id, sellerId: null } });
  if (!has) await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
  console.log(`  super administrateur : ${email}`);
}

async function main() {
  console.log('Seed YIANEN — référentiels');
  await seedAccess();
  await seedLogistics();
  await seedFinance();
  await seedSettings();
  await seedSuperAdmin();
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
