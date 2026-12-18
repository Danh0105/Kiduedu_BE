import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Số thập phân dương dạng chuỗi, tối đa 6 chữ số lẻ (khớp numeric(20,6) của manufacturing-services). */
const DECIMAL = /^(?!0+(\.0+)?$)\d{1,14}(\.\d{1,6})?$/;

export class ItemQueryDto {
  /** material = chỉ vật tư (danh mục "Vật tư" và danh mục con); product = mọi sản phẩm (chọn thành phẩm). */
  @IsIn(['material', 'product'])
  kind: 'material' | 'product' = 'product';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class BomListQueryDto {
  @IsOptional()
  @IsIn(['DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class BomLineDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @Matches(DECIMAL, { message: 'quantity phải là số dương, tối đa 6 chữ số thập phân' })
  quantity: string;

  /** % hao hụt, 0 ≤ x < 100. */
  @IsOptional()
  @Matches(/^\d{1,2}(\.\d{1,6})?$/, { message: 'scrapPercent phải từ 0 đến dưới 100' })
  scrapPercent?: string;
}

export class CreateBomDto {
  /** Mã công thức; bỏ trống = CT-<mã phân loại thành phẩm>. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, { message: 'code chỉ gồm chữ, số, . _ -' })
  code?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  outputVariantId: number;

  @Matches(DECIMAL, { message: 'outputQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  outputQuantity: string;

  @ValidateNested({ each: true })
  @Type(() => BomLineDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  lines: BomLineDto[];
}

export class UpdateBomDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  outputVariantId?: number;

  @IsOptional()
  @Matches(DECIMAL, { message: 'outputQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  outputQuantity?: string;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => BomLineDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  lines?: BomLineDto[];
}

export class ApproveBomDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  note?: string;
}

export class RejectBomDto {
  @IsString()
  @IsNotEmpty({ message: 'Cần ghi lý do trả lại' })
  @MaxLength(2000)
  note: string;
}
