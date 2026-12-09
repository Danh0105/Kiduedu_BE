import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { TAX_CODE_PATTERN, normalizeTaxCode } from '../tax-code';

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  );
const TaxCode = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (normalizeTaxCode(value) ?? value.trim()) : value,
  );

export class CreateTaxInformationDto {
  @IsOptional()
  @IsIn(['company', 'individual'])
  buyerType?: 'company' | 'individual';

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập tên công ty / người mua' })
  @MaxLength(255)
  name: string;

  /** Bắt buộc với công ty. */
  @ValidateIf(
    (o: CreateTaxInformationDto) => (o.buyerType ?? 'company') === 'company' || o.taxCode != null,
  )
  @TaxCode()
  @IsString({ message: 'Vui lòng nhập mã số thuế' })
  @Matches(TAX_CODE_PATTERN, {
    message: 'Mã số thuế phải có 10 số, 13 số (chi nhánh) hoặc 12 số (CCCD)',
  })
  taxCode?: string | null;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập địa chỉ xuất hoá đơn' })
  @MaxLength(500)
  address: string;

  @IsOptional()
  @Trim()
  @IsEmail({}, { message: 'Email nhận hoá đơn không hợp lệ' })
  @MaxLength(100)
  email?: string | null;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  buyerName?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isDefault?: boolean;
}

/** Không cho đổi MST / loại người mua: đổi MST = pháp nhân khác → tạo bản mới. */
export class UpdateTaxInformationDto extends PartialType(
  OmitType(CreateTaxInformationDto, ['taxCode', 'buyerType'] as const),
) {}

/**
 * Xuất hoá đơn cho đơn hàng: chọn bản có sẵn (taxInformationId, khách đăng nhập) hoặc nhập mới
 * (được lưu vào thông tin xuất hoá đơn của khách).
 */
export class OrderInvoiceDto extends PartialType(CreateTaxInformationDto) {
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  taxInformationId?: number;
}
