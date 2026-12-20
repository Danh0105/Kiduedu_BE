import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { toOptionalNumber } from 'src/inventory/dto/query-transforms';

export class IssueQueryDto {
  /** 0 hoặc bỏ trống = mọi kho. */
  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(0)
  warehouseId?: number;
}
