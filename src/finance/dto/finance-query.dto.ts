import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class FinanceRangeDto {
  /** YYYY-MM-DD, giờ Việt Nam */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class FinanceVouchersQueryDto extends FinanceRangeDto {
  @IsOptional() @IsIn(['RECEIVED', 'PAID']) voucherType?: 'RECEIVED' | 'PAID';
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) size: number = 50;
}
