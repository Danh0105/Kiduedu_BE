import { IsString, IsInt, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePromotionBannerDto {
  @Type(() => Number) @IsInt() @Min(1) promotionId: number;
  @IsString() imageUrl: string;
}
