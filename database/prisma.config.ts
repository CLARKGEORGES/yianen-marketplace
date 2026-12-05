import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Migrations : moteur de schéma Prisma standard (téléchargé par la CLI).
// Utiliser MIGRATION_DATABASE_URL (compte DDL) ; l'application utilise un compte restreint (DATABASE_URL).
// Le client applicatif fonctionne sans binaire Rust (engineType = "client" + @prisma/adapter-mariadb).
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: { path: path.join('prisma', 'migrations'), seed: 'tsx seeds/seed.ts' },
});
