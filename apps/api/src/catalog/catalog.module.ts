import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminSellersController } from '../sellers/admin-sellers.controller';
import { SellerApplicationController } from '../sellers/seller-application.controller';
import { SellerContext } from '../sellers/seller-context';
import { SellerService } from '../sellers/seller.service';
import { CategoriesController } from './categories';
import { MediaService } from './media.service';
import { ModerationController } from './moderation.controller';
import { ProductService } from './product.service';
import { PublicCatalogController } from './public-catalog.controller';
import { SellerCatalogController } from './seller-catalog.controller';

@Module({
  imports: [AuthModule],
  controllers: [SellerApplicationController, AdminSellersController, CategoriesController, SellerCatalogController, ModerationController, PublicCatalogController],
  providers: [SellerService, SellerContext, MediaService, ProductService],
})
export class CatalogModule {}
