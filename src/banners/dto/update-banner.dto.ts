import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateBannerDto, toBoolean } from './create-banner.dto';

export class UpdateBannerDto extends PartialType(CreateBannerDto) {
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  clear?: boolean;
}
