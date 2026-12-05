import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaService } from '../catalog/media.service';
import { IdempotencyService } from '../common/idempotency.service';
import { DeliveryConfigController } from '../logistics/delivery-config.controller';
import { DeliveryQuoteService } from '../logistics/delivery-quote.service';
import { SellerContext } from '../sellers/seller-context';
import { AddressesController } from './addresses.controller';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { CheckoutService } from './checkout.service';
import { CouponsController } from './coupons.controller';
import { OrderLifecycleService } from './order-lifecycle.service';
import { AdminOrdersController, CustomerOrdersController, SellerOrdersController } from './orders.controller';

@Module({
  imports: [AuthModule],
  controllers: [AddressesController, CartController, CustomerOrdersController, SellerOrdersController, AdminOrdersController, DeliveryConfigController, CouponsController],
  providers: [CartService, CheckoutService, OrderLifecycleService, DeliveryQuoteService, IdempotencyService, MediaService, SellerContext],
})
export class OrdersModule {}
