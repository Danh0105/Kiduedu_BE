import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PROMOTION_TYPES, type PromotionType } from '../promotion-rules';

export const DISCOUNT_TYPES = ['percentage', 'fixed_amount'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

/** '' / null → null (xoá giá trị); chuỗi số → number; còn lại giữ nguyên để validator báo lỗi. */
const toNullableNumber = () =>
  Transform(({ value }: { value: unknown }) => {
    if (value === '' || value === null) return null;
    if (typeof value === 'string' && value.trim() !== '' && !isNaN(Number(value)))
      return Number(value);
    return value;
  });

const toBoolean = () =>
  Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    return value;
  });

/** Chỉ bỏ qua khi không gửi (undefined); null vẫn bị kiểm tra. */
const IfPresent = () => ValidateIf((_: object, value: unknown) => value !== undefined);

/**
 * Tạo / sửa khuyến mãi. Mọi trường đều tuỳ chọn ở tầng DTO; PromotionsService.clean
 * kiểm tra các ràng buộc sau khi gộp với bản ghi hiện tại (tên, khoảng ngày, ref_id…).
 */
export class PromotionWriteDto {
  @IfPresent()
  @IsString({ message: 'Tên khuyến mãi không hợp lệ' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  /** ORDER | PRODUCT | PRODUCT_DETAIL | CATEGORY (không phân biệt hoa thường). */
  @IfPresent()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toUpperCase() : value,
  )
  @IsIn(PROMOTION_TYPES, { message: `type phải là ${PROMOTION_TYPES.join(', ')}` })
  type?: PromotionType;

  @IsOptional()
  @toNullableNumber()
  @IsInt({ message: 'ref_id không hợp lệ' })
  @Min(1)
  refId?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string | null;

  @IfPresent()
  @IsIn(DISCOUNT_TYPES, { message: 'discountType phải là percentage hoặc fixed_amount' })
  discountType?: DiscountType;

  @IfPresent()
  @Type(() => Number)
  @IsNumber({}, { message: 'Giá trị giảm không hợp lệ' })
  @IsPositive({ message: 'Giá trị giảm không hợp lệ' })
  discountValue?: number;

  @IfPresent()
  @IsISO8601({}, { message: 'Ngày bắt đầu không hợp lệ' })
  startDate?: string;

  @IfPresent()
  @IsISO8601({}, { message: 'Ngày kết thúc không hợp lệ' })
  endDate?: string;

  /** Số lượt dùng tối đa; null = không giới hạn. */
  @IsOptional()
  @toNullableNumber()
  @IsInt({ message: 'Số lượng phải là số nguyên từ 0 trở lên' })
  @Min(0, { message: 'Số lượng phải là số nguyên từ 0 trở lên' })
  quantity?: number | null;

  @IsOptional()
  @toNullableNumber()
  @IsNumber({}, { message: 'Giá trị đơn tối thiểu không hợp lệ' })
  @Min(0, { message: 'Giá trị đơn tối thiểu không hợp lệ' })
  minOrderValue?: number | null;

  @IfPresent()
  @toBoolean()
  @IsBoolean()
  isActive?: boolean;
}

export class PromotionsQueryDto {
  @IsOptional()
  @toBoolean()
  @IsBoolean()
  isActive?: boolean;
}

/** Dòng hàng gửi kèm khi áp voucher; thiếu/sai giá trị thì dòng đó bị bỏ qua như trước. */
export class ApplyVoucherItemDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: true })
  variantId?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: true })
  quantity?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: true })
  pricePerUnit?: number | null;
}

export class ApplyVoucherDto {
  @IsString({ message: 'Thiếu mã voucher' })
  @IsNotEmpty({ message: 'Thiếu mã voucher' })
  @MaxLength(50)
  code: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Tổng tiền đơn hàng không hợp lệ' })
  @Min(0)
  orderTotal?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ApplyVoucherItemDto)
  items?: ApplyVoucherItemDto[];
}
