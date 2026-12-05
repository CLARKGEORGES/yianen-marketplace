import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SellerContext } from '../sellers/seller-context';
import { AdminFinanceController } from './admin-finance.controller';
import { CommissionRulesController } from './commission-rules.controller';
import { PayoutService } from './payout.service';
import { AdminPayoutsController, SellerFinanceController } from './payouts.controller';

@Module({
  imports: [AuthModule],
  controllers: [CommissionRulesController, AdminFinanceController, SellerFinanceController, AdminPayoutsController],
  providers: [PayoutService, SellerContext],
})
export class FinanceModule {}
