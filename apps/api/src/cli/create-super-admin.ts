import 'reflect-metadata';
import { createPrismaClient } from '@yianen/database';
import { emailSchema, passwordSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import { PasswordService } from '../security/password.service';

/**
 * Crée (ou promeut) le premier super administrateur.
 *   SUPERADMIN_EMAIL=... SUPERADMIN_PASSWORD=... DATABASE_URL=... node dist/cli/create-super-admin.js
 * Le mot de passe n'est jamais journalisé ; il est haché en argon2id.
 */
async function main() {
  const email = emailSchema.parse(process.env.SUPERADMIN_EMAIL);
  const password = passwordSchema.parse(process.env.SUPERADMIN_PASSWORD);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL manquant');
  const prisma = createPrismaClient(url);
  try {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    const hash = await new PasswordService().hash(password);
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: { publicId: ulid(), email, passwordHash: hash, emailVerifiedAt: new Date(), firstName: process.env.SUPERADMIN_FIRST_NAME ?? 'Super', lastName: process.env.SUPERADMIN_LAST_NAME ?? 'Administrateur' },
    });
    const has = await prisma.userRole.findFirst({ where: { userId: user.id, roleId: role.id, sellerId: null } });
    if (!has) await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await prisma.auditLog.create({ data: { action: 'access.super_admin_bootstrap', resourceType: 'user', resourceId: user.publicId, actorRole: 'CLI' } });
    process.stdout.write(`Super administrateur prêt : ${email}${has ? ' (déjà existant)' : ''}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
