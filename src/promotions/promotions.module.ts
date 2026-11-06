import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Promotion } from './entities/promotion.entity';
import { PromotionApplicability } from './entities/promotion-applicability.entity';
import { PromotionsService } from './promotions.service';
import { PromotionsController } from './promotions.controller';
import { PromotionBanner } from './entities/promotion-banner.entity';
import { PromotionBannerController } from './promotion-banner.controller';
import { PromotionBannerService } from './promotion-banner.service';

@Module({
  imports: [TypeOrmModule.forFeature([Promotion, PromotionApplicability, PromotionBanner])],
  controllers: [PromotionsController, PromotionBannerController],
  providers: [PromotionsService, PromotionBannerService],
  exports: [PromotionsService],
})
export class PromotionsModule { }
