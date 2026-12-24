import { IsString, IsInt, IsNumber, IsOptional, IsIn, Min, Max, IsObject } from 'class-validator';
import { Type } from 'class-transformer';
import { ToIdList } from './validators';

export class GetProductsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
  /** ?category_id=1,2 (gồm cả danh mục con) */
  @IsOptional() @ToIdList() @IsInt({ each: true }) @Min(1, { each: true }) category_id?: number[];
  /** ?brand_id=1,2 */
  @IsOptional() @ToIdList() @IsInt({ each: true }) @Min(1, { each: true }) brand_id?: number[];
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) min?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) max?: number;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) featured?: number;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) discount?: number;
  @IsOptional() @IsString() sort?: string;
  @IsOptional() @IsString() q?: string;
  /** ?attr[color]=red,blue&attr[size]=m */
  @IsOptional() @IsObject() attr?: Record<string, string | string[]>;
}
