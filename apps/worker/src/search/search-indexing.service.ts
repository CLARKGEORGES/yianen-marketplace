import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { MeiliClient, ProductIndexer } from '@yianen/search';
import { WORKER_ENV, type WorkerEnv } from '../env';
import { DomainEventsConsumer } from '../events/domain-events.consumer';

/** Événements qui modifient la visibilité ou le contenu d'un produit dans la recherche. */
export const PRODUCT_EVENTS = ['product.published', 'product.updated', 'product.unpublished', 'product.archived', 'product.rejected', 'product.resubmitted', 'product.stock_changed'];
export const SELLER_EVENTS = ['seller.approve', 'seller.suspend', 'seller.reactivate', 'seller.close', 'seller.store_updated'];

@Injectable()
export class SearchIndexingService implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('SearchIndexing');
  private readonly prisma: PrismaClient;
  readonly indexer: ProductIndexer;
  private readonly meili: MeiliClient;

  constructor(@Inject(WORKER_ENV) private readonly env: WorkerEnv, private readonly consumer: DomainEventsConsumer) {
    this.prisma = createPrismaClient(env.DATABASE_URL, { poolSize: 3 });
    this.meili = new MeiliClient(env.MEILISEARCH_HOST, env.MEILISEARCH_API_KEY);
    this.indexer = new ProductIndexer(this.prisma, this.meili, env.MEILISEARCH_PRODUCTS_INDEX);
  }

  /** Gestionnaires enregistrés AVANT le démarrage du consommateur (onApplicationBootstrap) : aucun événement perdu au lancement. */
  onModuleInit() {
    for (const type of PRODUCT_EVENTS) {
      this.consumer.register(type, async (e) => { this.logger.debug?.(`${type} ${await this.indexer.syncProduct(e.aggregateId)} ${e.aggregateId}`); });
    }
    for (const type of SELLER_EVENTS) {
      this.consumer.register(type, async (e) => { this.logger.log(`${type} : ${await this.indexer.syncSeller(e.aggregateId)} produit(s) resynchronisé(s)`); });
    }
  }

  async onApplicationBootstrap() {
    await this.meili.ensureProductsIndex(this.env.MEILISEARCH_PRODUCTS_INDEX).catch((e) => this.logger.error(`Index indisponible : ${(e as Error).message}`));
  }

  async onApplicationShutdown() {
    await this.prisma.$disconnect();
  }
}
