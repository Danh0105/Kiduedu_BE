import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CheckinDto {
  @IsString()
  @IsNotEmpty({ message: 'QR không hợp lệ' })
  @MaxLength(255)
  qrCode: string;
}

export class CheckinRedirectQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  code?: string;
}
