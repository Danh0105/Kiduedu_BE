import { Transform } from 'class-transformer';
import { IsString, IsBoolean, IsOptional } from 'class-validator';

/** multipart/form-data gửi boolean dạng chuỗi: 'true' | 'false' | '1' | '0'. */
export const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
};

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
  @Transform(toBoolean)
  @IsBoolean()
  isActive?: boolean;
}
