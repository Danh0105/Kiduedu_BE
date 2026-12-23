import {
  IsString,
  IsInt,
  IsNumber,
  IsOptional,
  IsIn,
  Min,
  Max,
  IsDateString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ToIdList } from './validators';

export class AdminProductQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) category_id?: number;
  /** ?brand_id=1,2 */
  @IsOptional() @ToIdList() @IsInt({ each: true }) @Min(1, { each: true }) brand_id?: number[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) created_by?: number;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) min_price?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) max_price?: number;
  @IsOptional() @IsDateString() from_date?: string;
  @IsOptional() @IsDateString() to_date?: string;
  @IsOptional() @IsIn(['in_stock', 'out_of_stock']) stock?: string;
  @IsOptional() @IsString() sort?: string;
  @IsOptional() @IsString() q?: string;
}
