import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { toOptionalNumber } from 'src/inventory/dto/query-transforms';

export class TransactionQueryDto {
  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  variantId?: number;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  warehouseId?: number;
}
