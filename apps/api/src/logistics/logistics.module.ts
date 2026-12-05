import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SellerContext } from '../sellers/seller-context';
import { CodService } from './cod.service';
import { CourierController } from './courier.controller';
import { CourierService } from './courier.service';
import { AdminLogisticsController, CodFinanceController } from './logistics.controller';
import { LogisticsService } from './logistics.service';
import { TrackingController } from './tracking.controller';

@Module({
  imports: [AuthModule],
  controllers: [AdminLogisticsController, CodFinanceController, CourierController, TrackingController],
  providers: [LogisticsService, CourierService, CodService, SellerContext],
})
export class LogisticsModule {}
