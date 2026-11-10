import { IsInt, IsNumber, IsOptional, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateInventoryBatchDto {
  @Type(() => Number) @IsInt() @Min(1) variant_id: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) receipt_item_id?: number;
  @Type(() => Number) @IsNumber() @Min(0) unit_cost: number;
  @Type(() => Number) @IsInt() @Min(1) quantity: number;
}
