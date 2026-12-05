import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SellerContext } from '../sellers/seller-context';
import { DashboardsController } from './dashboards.controller';

@Module({ imports: [AuthModule], controllers: [DashboardsController], providers: [SellerContext] })
export class DashboardsModule {}
