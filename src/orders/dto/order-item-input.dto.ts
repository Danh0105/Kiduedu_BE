import { IsInt, IsNumber, IsOptional, Min } from 'class-validator';

export class OrderItemInputDto {
  /** SKU = product_detail_id (bắt buộc). */
  @IsInt()
  @Min(1)
  variantId: number;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  pricePerUnit?: number;
}
