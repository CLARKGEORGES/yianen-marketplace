import { DynamicModule, Module } from '@nestjs/common';
import { WORKER_ENV, type WorkerEnv } from './env';
import { OutboxRelayService } from './outbox/outbox-relay.service';
import { DomainEventsConsumer } from './events/domain-events.consumer';
import { SearchIndexingService } from './search/search-indexing.service';
import { OrdersMaintenanceService } from './orders/orders-maintenance.service';
import { FinanceMaintenanceService } from './finance/finance-maintenance.service';

@Module({})
export class WorkerModule {
  static forRoot(env: WorkerEnv): DynamicModule {
    return {
      module: WorkerModule,
      providers: [{ provide: WORKER_ENV, useValue: env }, OutboxRelayService, DomainEventsConsumer, SearchIndexingService, OrdersMaintenanceService, FinanceMaintenanceService],
      exports: [DomainEventsConsumer],
    };
  }
}
