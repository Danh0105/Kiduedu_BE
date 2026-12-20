import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

const MAX_INT = 2_147_483_647;

/** POST /cart/:userId/items — SKU gửi qua productDetailId (hoặc tên cũ variantId). */
export class AddCartItemDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'productDetailId không hợp lệ' })
  @Min(1)
  @Max(MAX_INT)
  productDetailId?: number;

  /** Tên cũ của productDetailId. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'variantId không hợp lệ' })
  @Min(1)
  @Max(MAX_INT)
  variantId?: number;

  /** Mặc định 1. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Số lượng phải là số nguyên lớn hơn 0' })
  @Min(1, { message: 'Số lượng phải là số nguyên lớn hơn 0' })
  @Max(MAX_INT)
  quantity?: number;
}

/** PUT /cart/:userId/items/:productDetailId */
export class UpdateCartItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Số lượng phải là số nguyên lớn hơn 0' })
  @Min(1, { message: 'Số lượng phải là số nguyên lớn hơn 0' })
  @Max(MAX_INT)
  quantity: number;
}
