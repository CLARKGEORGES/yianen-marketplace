import { DynamicModule, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { API_ENV, type ApiEnv } from './config/env';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { RequestIdMiddleware } from './common/request-id.middleware';
import { AuthModule } from './auth/auth.module';
import { CatalogModule } from './catalog/catalog.module';
import { OrdersModule } from './orders/orders.module';
import { FinanceModule } from './finance/finance.module';
import { LogisticsModule } from './logistics/logistics.module';
import { DisputesModule } from './disputes/disputes.module';
import { DashboardsModule } from './dashboards/dashboards.module';
import { PlatformModule } from './platform/platform.module';
import { HealthModule } from './health/health.module';
import { InfraModule } from './infra/infra.module';

@Module({})
export class AppModule implements NestModule {
  static forRoot(env: ApiEnv): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [InfraModule, PlatformModule, HealthModule, AuthModule, CatalogModule, OrdersModule, FinanceModule, LogisticsModule, DisputesModule, DashboardsModule],
      providers: [
        { provide: API_ENV, useValue: env },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
      exports: [API_ENV],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
