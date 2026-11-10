import { IsString, IsBoolean, IsOptional } from 'class-validator';

export class CreateBannerDto {
  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  linkUrl?: string;
  @IsString()
  imageUrl: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
