import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ALLOCATION_STRATEGIES,
  TRACKING_TYPES,
} from 'src/product-details/entities/product-detail.entity';
import type {
  AllocationStrategy,
  TrackingType,
} from 'src/product-details/entities/product-detail.entity';
import { PRICE_TYPES } from 'src/product-details/price-types';
import type { AttrInput } from 'src/product-details/product-detail-eav';
import {
  IsScalarOrScalarArray,
  IsStringOrNumber,
  ToBoolean,
  ToNullableNumber,
  ToUpperCase,
  IsArrayRecord,
} from 'src/products/dto/validators';
import type { Scalar } from 'src/products/dto/validators';

/**
 * Giá trị một thuộc tính EAV. Tham chiếu theo attributeId hoặc code; option theo id, value hoặc nhãn.
 * Kiểu của `value` phụ thuộc data_type nên được kiểm chi tiết trong normalizeAttributeValues.
 */
export class AttrInputDto implements AttrInput {
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) attributeId?: number | null;
  @IsOptional() @IsString() @MaxLength(64) code?: string;
  @IsOptional() @IsStringOrNumber() optionId?: number | string | null;
  @IsOptional() @IsArray() @IsStringOrNumber({ each: true }) optionIds?: (number | string)[] | null;
  @IsOptional() @IsScalarOrScalarArray() value?: Scalar | Scalar[] | null;
}

/** Một dòng giá (giữ lịch sử). */
export class DetailPriceInputDto {
  @Type(() => Number) @IsNumber() @Min(0) price: number;
  @IsOptional() @IsIn(PRICE_TYPES) priceType?: (typeof PRICE_TYPES)[number];
  @IsOptional() @IsString() @Length(3, 3) currencyCode?: string;
  @IsOptional() @IsISO8601() startAt?: string | null;
  @IsOptional() @IsISO8601() endAt?: string | null;
}

/** Body một product detail (nhận cả tên trường cũ variantId/variantName của FE cũ). */
export class DetailInputDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) productDetailId?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) variantId?: number | null;
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @IsOptional() @IsString() @MaxLength(255) variantName?: string;
  /** Dài quá 100 ký tự bị cắt (như cũ). */
  @IsOptional() @IsString() barcode?: string | null;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
  /** JSON mô tả cũ: object (FE cũ có thể gửi mảng). */
  @IsOptional()
  @ValidateIf((o: DetailInputDto) => !Array.isArray(o.specs))
  @IsObject()
  specs?: Record<string, unknown> | unknown[] | null;
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) unitId?: number | null;
  @IsOptional() @ToUpperCase() @IsIn(TRACKING_TYPES) trackingType?: TrackingType;
  @IsOptional() @ToUpperCase() @IsIn(ALLOCATION_STRATEGIES) allocationStrategy?: AllocationStrategy;
  @IsOptional() @ToBoolean() @IsBoolean() requireExpiry?: boolean;
  @IsOptional() @ToNullableNumber() @IsInt() @Min(0) lowStockThreshold?: number | null;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttrInputDto)
  attributes?: AttrInputDto[];
  /** true = kết thúc giá khuyến mãi đang/sắp áp dụng (trước khi thêm prices mới). */
  @IsOptional() @ToBoolean() @IsBoolean() endPromo?: boolean;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DetailPriceInputDto)
  prices?: DetailPriceInputDto[];
}

/** POST /products/:productId/details/generate — { axes: { color: [1,2], size: [5,6,7] } }. */
export class GenerateDetailsDto {
  @IsObject({ message: 'Chọn ít nhất một nhóm option' })
  @IsArrayRecord()
  axes: Record<string, (number | string)[]>;
}

/** PUT /products/:productId/details/common-attributes — { attributes: [{ code, value }] }. */
export class CommonAttributesDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttrInputDto)
  attributes?: AttrInputDto[];
}
