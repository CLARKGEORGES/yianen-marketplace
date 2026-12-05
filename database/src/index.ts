import { PrismaClient } from '../generated/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';

export * from '../generated/client';

/**
 * Crée un client Prisma sans moteur Rust (driver adapter MariaDB, compatible MySQL 8.4).
 * `timezone=Z` : toutes les dates sont lues/écrites en UTC.
 */
export function createPrismaClient(databaseUrl: string, options: { poolSize?: number } = {}): PrismaClient {
  const url = new URL(databaseUrl);
  if (!url.searchParams.has('allowPublicKeyRetrieval')) url.searchParams.set('allowPublicKeyRetrieval', 'true');
  if (options.poolSize) url.searchParams.set('connectionLimit', String(options.poolSize));
  return new PrismaClient({ adapter: new PrismaMariaDb(url.toString()) });
}
