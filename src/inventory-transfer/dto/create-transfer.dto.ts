import {
  IsString,
  IsInt,
  IsOptional,
  IsArray,
  Min,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';
export class TransferItemDto {
  @IsInt() @Min(1) variantId: number;
  @IsInt() @Min(1) quantity: number;
}

export class CreateTransferDto {
  @IsOptional() @IsString() transferCode?: string;
  @IsOptional() @IsString() note?: string;
  @Type(() => Number) @IsInt() @Min(1) fromWarehouse: number;
  @Type(() => Number) @IsInt() @Min(1) toWarehouse: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TransferItemDto)
  items: TransferItemDto[];
}
