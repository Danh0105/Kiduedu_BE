import {
  IsString,
  IsInt,
  IsNumber,
  IsOptional,
  IsArray,
  Min,
  ValidateNested,
  ArrayMinSize,
  Matches,
  MaxLength,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';
export class ReceiptItemDto {
  @IsInt() @Min(1) variantId: number;
  @IsInt() @Min(1) quantity: number;
  @IsNumber() @Min(0) unitCost: number;
  /** Số lô tuỳ chọn; trống → BE đặt RI-<id dòng>. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, { message: 'Số lô chỉ gồm chữ, số, . _ / -' })
  batchNumber?: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'NSX dạng YYYY-MM-DD' })
  manufacturedOn?: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'HSD dạng YYYY-MM-DD' })
  expiresOn?: string;
}

export class CreateReceiptDto {
  /** Bỏ qua: số phiếu do BE cấp (NK + ngày + 4 số). Giữ để client cũ không lỗi. */
  @IsOptional() @IsString() receiptCode?: string;
  @IsOptional() @IsIn(['PURCHASE', 'CUSTOMER_RETURN', 'OTHER']) reasonCode?: string;
  @IsOptional() @IsIn(['ORDER', 'PURCHASE_ORDER', 'OTHER']) referenceType?: string;
  @IsOptional() @IsString() @MaxLength(100) referenceNo?: string;
  @IsOptional() @IsString() note?: string;
  @Type(() => Number) @IsInt() @Min(1) warehouseId: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) supplierId?: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items: ReceiptItemDto[];
}
