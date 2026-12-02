import {
  IsString,
  IsInt,
  IsOptional,
  IsArray,
  Min,
  ValidateNested,
  ArrayMinSize,
  IsIn,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
export class TransferItemDto {
  @IsInt() @Min(1) variantId: number;
  @IsInt() @Min(1) quantity: number;
}

export class CreateTransferDto {
  @IsOptional() @IsString() transferCode?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsIn(['ORDER', 'PURCHASE_ORDER', 'OTHER']) referenceType?: string;
  @IsOptional() @IsString() @MaxLength(100) referenceNo?: string;
  @Type(() => Number) @IsInt() @Min(1) fromWarehouse: number;
  @Type(() => Number) @IsInt() @Min(1) toWarehouse: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TransferItemDto)
  items: TransferItemDto[];
}
