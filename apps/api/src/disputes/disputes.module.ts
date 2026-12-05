import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SellerContext } from '../sellers/seller-context';
import { DisputesController } from './disputes.controller';
import { DisputesService } from './disputes.service';

@Module({ imports: [AuthModule], controllers: [DisputesController], providers: [DisputesService, SellerContext] })
export class DisputesModule {}
