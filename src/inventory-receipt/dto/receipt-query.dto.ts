import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class ReceiptQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) warehouseId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) supplierId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsIn(['import', 'export']) type?: 'import' | 'export';
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) minTotal?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxTotal?: number;
}
