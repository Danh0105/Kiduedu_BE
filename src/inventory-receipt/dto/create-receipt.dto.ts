import {
  IsString,
  IsInt,
  IsNumber,
  IsOptional,
  IsArray,
  Min,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';
export class ReceiptItemDto {
  @IsInt() @Min(1) variantId: number;
  @IsInt() @Min(1) quantity: number;
  @IsNumber() @Min(0) unitCost: number;
}

export class CreateReceiptDto {
  @IsOptional() @IsString() receiptCode?: string;
  @IsOptional() @IsString() note?: string;
  @Type(() => Number) @IsInt() @Min(1) warehouseId: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) supplierId?: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items: ReceiptItemDto[];
}
