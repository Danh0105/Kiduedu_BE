import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';

export class GenVietQrDataDto {
  @IsString()
  accountNumber: string;

  @IsOptional()
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  purposeOfTrans?: string;
}

export class GenVietQrDto {
  @IsOptional()
  @IsString()
  requestId?: string;

  @IsOptional()
  @IsString()
  merchantId?: string;

  @IsOptional()
  @IsString()
  providerId?: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  version?: string;

  @IsOptional()
  @IsString()
  clientDt?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  clientIP?: string;

  @ValidateNested()
  @Type(() => GenVietQrDataDto)
  data: GenVietQrDataDto;

  // 🔥 BẮT BUỘC PHẢI CÓ
  @IsOptional()
  @IsString()
  signature?: string;
}
