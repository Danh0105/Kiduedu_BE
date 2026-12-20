import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { UNIT_DIMENSIONS } from '../product-unit.entity';
import type { UnitDimension } from '../product-unit.entity';
import { ToBoolean, ToUpperCase } from 'src/products/dto/validators';

/** Body tạo / sửa đơn vị tính (POST /units, PATCH /units/:id). Service kiểm định dạng code. */
export class UnitInputDto {
  @IsOptional() @IsString() @MaxLength(32) code?: string;
  /** Dài quá 100 ký tự bị cắt (như cũ). */
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @IsOptional() @ToUpperCase() @IsIn(UNIT_DIMENSIONS) dimension?: UnitDimension;
  @IsOptional() @ToBoolean() @IsBoolean() allowsFraction?: boolean;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
}
