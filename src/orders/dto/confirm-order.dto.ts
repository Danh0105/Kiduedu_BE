import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

const MAX_INT = 2_147_483_647;

/** Một dòng xác nhận đơn: SKU + số lượng + lô (batchId; bản cũ chọn lô theo unitCost). */
export class ConfirmOrderItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Biến thể hoặc số lượng xác nhận không hợp lệ.' })
  @Min(1, { message: 'Biến thể hoặc số lượng xác nhận không hợp lệ.' })
  @Max(MAX_INT)
  variantId: number;

  @Type(() => Number)
  @IsInt({ message: 'Biến thể hoặc số lượng xác nhận không hợp lệ.' })
  @Min(1, { message: 'Biến thể hoặc số lượng xác nhận không hợp lệ.' })
  @Max(MAX_INT)
  quantity: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Lô hàng đã chọn không hợp lệ.' })
  @Min(1, { message: 'Lô hàng đã chọn không hợp lệ.' })
  @Max(MAX_INT)
  batchId?: number | null;

  /** Cách cũ: chọn lô theo giá vốn khi không có batchId. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Lô hàng đã chọn không hợp lệ.' })
  unitCost?: number | null;
}

/** POST /orders/confirm/:id */
export class ConfirmOrderDto {
  @IsArray({ message: 'Chọn lô cho các sản phẩm trong đơn hàng.' })
  @ArrayNotEmpty({ message: 'Chọn lô cho các sản phẩm trong đơn hàng.' })
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ConfirmOrderItemDto)
  items: ConfirmOrderItemDto[];
}
