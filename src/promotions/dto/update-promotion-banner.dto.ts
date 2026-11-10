import { PartialType } from '@nestjs/mapped-types';
import { CreatePromotionBannerDto } from './create-promotion-banner.dto';
export class UpdatePromotionBannerDto extends PartialType(CreatePromotionBannerDto) {}
