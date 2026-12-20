import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CustomerType } from 'src/customers/entities/customer.entity';
import { OrderItemInputDto } from './order-item-input.dto';
import { OrderInvoiceDto } from 'src/tax-information/dto/tax-information.dto';

export enum PaymentMethod {
  MOMO = 'momo',
  COD = 'cod',
  BANK = 'vnpay',
  VIETQR = 'vietqr',
}

/** Địa chỉ giao hàng nhập tay; full_name / phone_number là tên và SĐT người nhận. */
export class AddressDto {
  @IsString()
  full_name: string;

  @IsString()
  phone_number: string;

  @IsString()
  street: string;

  @IsString()
  ward: string;

  @IsString()
  district: string;

  @IsString()
  city: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' || value === '1' ? true : value === 'false' || value === '0' ? false : value,
  )
  @IsBoolean()
  is_default?: boolean;
}

/**
 * Dữ liệu đặt hàng (POST /orders, POST /users/register-individual|register-business|register).
 * - Đã đăng nhập: đơn thuộc hồ sơ của tài khoản; dùng customerAddressId hoặc address.
 * - Không đăng nhập: khách được nhận diện bằng SĐT (guestPhone, mặc định là SĐT của address);
 *   chọn lại địa chỉ cũ bằng customerAddressId + guestPhone (xem POST /customers/lookup).
 */
export class CheckoutDto {
  @IsOptional()
  @IsEnum(CustomerType)
  customerType?: CustomerType;

  /** Tên khách (cá nhân). FE cũ gửi username; dùng khi không có fullName. */
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  username?: string;

  /** Email liên hệ; email giả *@noemail.local bị bỏ qua. */
  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  dateOfBirth?: string;

  /** @deprecated dùng invoice. FE cũ: tên công ty (khách doanh nghiệp). */
  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @IsString()
  businessEmail?: string;

  /** SĐT nhận diện khách không đăng nhập; mặc định lấy address.phone_number. */
  @IsOptional()
  @IsString()
  guestPhone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  customerAddressId?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items: OrderItemInputDto[];

  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @IsOptional()
  @IsNumber()
  @Min(0)
  promotionId?: number;

  /** Xuất hoá đơn VAT: chọn thông tin có sẵn (taxInformationId) hoặc nhập mới. Không gửi = không lấy hoá đơn. */
  @IsOptional()
  @ValidateNested()
  @Type(() => OrderInvoiceDto)
  invoice?: OrderInvoiceDto;
}
