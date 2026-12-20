import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

/** POST /viewed-products — { productId } */
export class RecordViewDto {
  @Type(() => Number)
  @IsInt({ message: 'productId không hợp lệ' })
  @Min(1, { message: 'productId không hợp lệ' })
  productId: number;
}

/** ?limit= — service giới hạn tối đa VIEWED_LIST_MAX (số lớn hơn bị hạ xuống, không báo lỗi). */
export class ViewedProductsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit không hợp lệ' })
  @Min(1, { message: 'limit không hợp lệ' })
  limit?: number;
}
