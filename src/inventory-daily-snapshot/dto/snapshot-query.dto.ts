import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Matches, Min } from 'class-validator';
import { toOptionalNumber, toOptionalValue } from 'src/inventory/dto/query-transforms';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class SnapshotQueryDto {
  @Transform(toOptionalValue)
  @IsOptional()
  @Matches(DAY, { message: 'date phải có dạng YYYY-MM-DD' })
  date?: string;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  warehouseId?: number;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  variantId?: number;
}

export class SnapshotDateParamDto {
  @Matches(DAY, { message: 'date phải có dạng YYYY-MM-DD' })
  date: string;
}
