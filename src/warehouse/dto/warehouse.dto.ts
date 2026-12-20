import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { toOptionalNumber, toOptionalValue } from 'src/inventory/dto/query-transforms';
import type { OverviewQuery } from '../warehouse-overview.service';

export class CreateWarehouseDto {
  @IsString()
  @IsNotEmpty({ message: 'Hãy nhập mã kho' })
  @MaxLength(20)
  warehouseCode: string;

  @IsString()
  @IsNotEmpty({ message: 'Hãy nhập tên kho' })
  @MaxLength(100)
  warehouseName: string;

  @IsOptional()
  @IsString()
  address?: string;
}

export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** GET /warehouses/overview — service still checks the range (from ≤ to, ≤ 366 ngày). */
export class OverviewQueryDto implements OverviewQuery {
  @Transform(toOptionalValue)
  @IsOptional()
  @Matches(DAY, { message: 'from/to phải có dạng YYYY-MM-DD' })
  from?: string;

  @Transform(toOptionalValue)
  @IsOptional()
  @Matches(DAY, { message: 'from/to phải có dạng YYYY-MM-DD' })
  to?: string;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt({ message: 'warehouseId không hợp lệ' })
  @Min(1, { message: 'warehouseId không hợp lệ' })
  warehouseId?: number;
}
