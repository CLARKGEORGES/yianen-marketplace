import 'reflect-metadata';
import { createPrismaClient } from '@yianen/database';
import { MeiliClient, ProductIndexer } from '@yianen/search';
import { loadWorkerEnv } from '../env';

/** Reconstruction complète de l'index produits : `pnpm --filter @yianen/worker reindex`. */
async function main() {
  const env = loadWorkerEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    const n = await new ProductIndexer(prisma, new MeiliClient(env.MEILISEARCH_HOST, env.MEILISEARCH_API_KEY), env.MEILISEARCH_PRODUCTS_INDEX).rebuild();
    process.stdout.write(`${n} produit(s) visibles indexés\n`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => { console.error(e); process.exit(1); });
